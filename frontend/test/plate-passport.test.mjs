import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { sha256, toUtf8Bytes } from 'ethers'
import { startPlateNetwork } from '../../backend/test-support/plateNetwork.js'

test('réservation signée, reprise, recherche publique et justificatif vérifiable', { timeout: 100000 }, async t => {
  const { app, admin, garage, registry, rpc, db, provider } = await startPlateNetwork(t)
  const api = app.listen(0, '127.0.0.1')
  await once(api, 'listening')
  t.after(() => { api.closeAllConnections(); api.close() })
  const frontend = fileURLToPath(new URL('..', import.meta.url))
  const vite = await createServer({ root: frontend, configFile: false, plugins: [react()], logLevel: 'error',
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1'),
      'import.meta.env.VITE_RPC_URL': JSON.stringify(rpc), 'import.meta.env.VITE_CONTRACT_ADDRESS': JSON.stringify(registry.target) },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [frontend, fileURLToPath(new URL('../../shared', import.meta.url))] },
      proxy: { '/api': 'http://127.0.0.1:' + api.address().port } } })
  await vite.listen()
  t.after(() => vite.close())
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const installWallet = (page, address) => page.addInitScript(({ rpc, address }) => {
    window.ethereum = { isMetaMask: true, selectedAddress: address, on() {}, removeListener() {},
      async request({ method, params = [] }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [address]
        const reply = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }) })
        const response = await reply.json()
        if (response.error) throw Object.assign(new Error(response.error.message), response.error)
        // Simule un cache MetaMask périmé pour les blocs consultés par numéro.
        if (method === 'eth_getBlockByNumber' && window.testStaleBlocks && response.result && !params[1]) {
          return { ...response.result, hash: '0x' + 'ab'.repeat(32) }
        }
        return response.result
      } }
  }, { rpc, address })
  const owner = await provider.getSigner(2)
  const operator = await browser.newPage()
  await installWallet(operator, admin.address)
  await operator.goto(origin + '/login')
  await operator.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await operator.waitForURL('**/admin')
  await operator.goto(origin + '/admin/vehicles/new')
  for (const [name, value] of Object.entries({ owner: owner.address, firstName: 'Camille', lastName: 'Exemple', registrationNumber: '230TUN2384', brand: 'Renault', model: 'Clio', year: '2021' })) {
    await operator.locator('[name=' + name + ']').fill(value)
  }
  const confirmUrl = '**/vehicles/reservations/*/confirm'
  await operator.route(confirmUrl, route => route.abort(), { times: 1 })
  await operator.getByRole('button', { name: 'Enregistrer sur la blockchain' }).click()
  await operator.locator('.vr-error').waitFor()
  const nonce = await provider.getTransactionCount(admin.address)
  await operator.getByRole('button', { name: 'Synchroniser la fiche' }).click()
  await operator.locator('.vr-success').waitFor()
  assert.equal(await provider.getTransactionCount(admin.address), nonce)
  const row = db.prepare("SELECT * FROM VEHICLES WHERE status='confirmed'").get()
  assert.ok(row)
  await operator.getByRole('button', { name: 'Enregistrer un autre véhicule' }).click()
  await operator.getByLabel('Adresse Ethereum du propriétaire').fill(owner.address)
  await operator.getByText('Fiche existante · coordonnées en lecture seule.').waitFor()
  for (const [name, expected] of [['firstName','Camille'],['lastName','Exemple']]) {
    const field = operator.locator('[name=' + name + ']')
    assert.equal(await field.inputValue(), expected)
    assert.equal(await field.isEditable(), false)
  }
  await operator.getByLabel('Adresse Ethereum du propriétaire').fill(garage.address)
  await operator.getByText('Nouveau propriétaire · renseignez ses coordonnées.').waitFor()
  assert.equal(await operator.getByLabel('Prénom', { exact: true }).inputValue(), '')
  await operator.getByRole('link', { name: 'Tableau de bord', exact: true }).click()
  await operator.getByRole('link', { name: 'Consulter les véhicules' }).click()
  await operator.waitForURL('**/admin/vehicles')
  const table = operator.getByRole('table', { name: 'Véhicules enregistrés' })
  await table.getByText('Renault Clio').waitFor()
  const search = operator.getByRole('searchbox', { name: 'Matricule ou référence Ethereum' })
  for (const query of ['INTROUVABLE', '230-tun 2384', row.vehicle_id]) {
    await search.fill(query)
    const reply = operator.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/v1/admin/vehicles' && new URL(response.url()).searchParams.get('q') === query)
    await operator.getByRole('button', { name: 'Rechercher', exact: true }).click()
    assert.equal((await reply).status(), 200)
    if (query === 'INTROUVABLE') await operator.getByText('Aucun véhicule trouvé pour cette recherche.').waitFor()
    else await table.getByText(row.vehicle_id, { exact: true }).waitFor()
  }
  await operator.getByRole('button', { name: 'Effacer' }).click()
  await table.getByRole('button', { name: 'Modifier' }).click()
  const dialog = operator.getByRole('dialog')
  await dialog.getByLabel('Année de fabrication').fill('2020')
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await table.getByRole('cell', { name: '2020', exact: true }).waitFor()
  await table.getByRole('button', { name: 'Supprimer' }).click()
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await table.getByRole('link', { name: 'Ouvrir le passeport de Renault Clio' }).click()
  await operator.waitForURL('**/vehicle/' + row.public_id)
  await (await registry.authorizeGarage(garage.address)).wait()
  const holder = await browser.newPage()
  await installWallet(holder, owner.address)
  await holder.goto(origin + '/login')
  await holder.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await holder.waitForURL('**/owner')
  const details = holder.getByRole('region', { name: 'Mes informations personnelles' })
  await details.getByText('Camille', { exact: true }).waitFor()
  await details.getByText('Exemple', { exact: true }).waitFor()
  await holder.getByRole('link', { name: 'Mes véhicules (1)', exact: true }).click()
  await holder.getByRole('link', { name: 'Historique et autorisations' }).click()
  const grant = holder.getByRole('button', { name: 'Autoriser', exact: true })
  await holder.evaluate(() => {
    const send = window.ethereum.request.bind(window.ethereum)
    window.ethereum.request = args => {
      if (args.method === 'eth_sendTransaction') {
        window.ethereum.request = send
        throw Object.assign(new Error('User rejected'), { code: 4001 })
      }
      return send(args)
    }
  })
  await holder.evaluate(() => { window.testStaleBlocks = true })
  await grant.click()
  await holder.getByText('Demande refusée dans MetaMask.').waitFor()
  assert.equal(await registry.isGarageAuthorizedForVehicle(row.vehicle_id, garage.address), false)
  await holder.evaluate(() => { window.testStaleBlocks = true })
  await grant.click()
  await holder.getByText('Autorisation confirmée.', { exact: true }).waitFor()
  const proof = 'Facture de test'
  const documentHash = sha256(toUtf8Bytes(proof))
  const maintenance = await registry.connect(garage).addMaintenance(row.vehicle_id, 12345, 0, documentHash)
  const mined = await maintenance.wait()
  const workshop = await browser.newPage()
  await installWallet(workshop, garage.address)
  await workshop.goto(origin + '/login')
  await workshop.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await workshop.waitForURL('**/garage')
  await workshop.getByRole('link', { name: 'Véhicules autorisés' }).click()
  await workshop.getByRole('link', { name: 'Ajouter une intervention' }).click()
  await workshop.getByText(row.vehicle_id, { exact: true }).waitFor()
  await holder.getByRole('button', { name: 'Révoquer' }).click()
  await holder.getByText('Révocation confirmée.', { exact: true }).waitFor()
  await holder.getByRole('heading', { name: 'Historique (1)' }).waitFor()
  await workshop.goto(origin + '/garage/permissions')
  await workshop.getByText('Aucun véhicule associé à ce portefeuille.').waitFor()
  await holder.evaluate(() => { window.testStaleBlocks = true })
  await grant.click()
  await holder.getByText('Autorisation confirmée.', { exact: true }).waitFor()
  const job = { garage: garage.address, vehicleId: row.vehicle_id, public_id: row.public_id, documentHash,
    documentId: crypto.randomUUID(), description: proof, mileage: '12345', lastMileage: '0', recordCount: '0',
    maintenanceType: 0, filename: 'preuve.pdf', fromBlock: mined.blockNumber - 1, nonce: maintenance.nonce, logIndex: 0 }
  const key = 'autotrust.maintenance.31337.' + registry.target + '.' + garage.address
  async function restoreAttempt(transactionHash, fields = {}) {
    await workshop.evaluate(([key, draft]) => sessionStorage.setItem(key, JSON.stringify(draft)),
      [key, { ...job, transactionHash, ...fields }])
    await workshop.goto(origin + '/garage/maintenance/new')
  }
  const success = workshop.getByRole('heading', { name: 'Transaction confirmée sur Ethereum', exact: true })
  await restoreAttempt(maintenance.hash)
  await success.waitFor()
  await workshop.getByText(maintenance.hash, { exact: true }).waitFor()
  // Un ancien logIndex et une intervention réelle au même nonce ne prouvent pas ce hash.
  const absent = sha256(toUtf8Bytes('tentative absente'))
  await restoreAttempt(absent)
  await workshop.getByRole('heading', { name: 'Transaction introuvable sur Hardhat Local' }).waitFor()
  assert.equal(await success.count(), 0)
  assert.equal(await workshop.getByRole('heading', { name: 'Indexation dans AutoTrust' }).count(), 0)
  await restoreAttempt(maintenance.hash, { mileage: '60000' })
  await workshop.getByRole('heading', { name: 'Intervention non confirmée' }).waitFor()
  const nonceBefore = await provider.getTransactionCount(garage.address)
  await provider.send('evm_setAutomine', [false])
  try {
    const reverted = await registry.connect(garage).addMaintenance(row.vehicle_id, 1, 0, documentHash, { gasLimit: 250000 })
    await restoreAttempt(reverted.hash, { nonce: reverted.nonce, mileage: '1' })
    await workshop.getByRole('heading', { name: 'Transaction en attente' }).waitFor()
    await provider.send('evm_mine', [])
    assert.equal((await provider.getTransactionReceipt(reverted.hash)).status, 0)
    await workshop.getByRole('button', { name: 'Vérifier le reçu', exact: true }).click()
    await workshop.getByRole('heading', { name: 'Transaction échouée sur Ethereum' }).waitFor()
    assert.equal(await success.count(), 0)
    await workshop.getByText(reverted.hash, { exact: true }).waitFor()
    await workshop.getByRole('button', { name: 'Revenir à la signature' }).click()
    await workshop.getByRole('button', { name: 'Signer avec MetaMask' }).waitFor()
    assert.equal(await provider.getTransactionCount(garage.address), nonceBefore + 1)
  } finally { await provider.send('evm_setAutomine', [true]) }
  // Le réseau de test est isolé. Simuler la disparition d'un bloc après une vraie signature.
  const snapshot = await provider.send('evm_snapshot', [])
  try {
    await workshop.getByLabel('Kilométrage à inscrire (km)').fill('12500')
    await workshop.getByRole('button', { name: 'Signer avec MetaMask' }).click()
    await success.waitFor()
    const signedHash = await workshop.locator('.am-chain code').first().textContent()
    assert.equal((await provider.getTransactionReceipt(signedHash)).status, 1)
    assert.equal(await registry.getMaintenanceCount(row.vehicle_id), 2n)
    await workshop.getByRole('link', { name: 'Tableau de bord', exact: true }).last().click()
  } finally { await provider.send('evm_revert', [snapshot]) }
  await workshop.getByRole('link', { name: 'Ajouter une intervention' }).click()
  await workshop.getByRole('heading', { name: 'Transaction introuvable sur Hardhat Local' }).waitFor()
  assert.equal(await success.count(), 0)
  await workshop.close()
  const buyer = await browser.newPage()
  await buyer.goto(origin + '/search')
  assert.equal(await buyer.evaluate(() => typeof window.ethereum), 'undefined')
  await buyer.getByPlaceholder('Exemple : 230TUN2384').fill('INCONNUE')
  await buyer.getByRole('button', { name: 'Rechercher le véhicule' }).click()
  await buyer.getByText('Aucun véhicule trouvé', { exact: true }).waitFor()
  await buyer.getByPlaceholder('Exemple : 230TUN2384').fill('230-tun 2384')
  await buyer.getByRole('button', { name: 'Rechercher le véhicule' }).click()
  await buyer.waitForURL('**/vehicle/' + row.public_id)
  await buyer.locator('.vh-timeline li').waitFor()
  const report = await buyer.locator('main').innerText()
  assert.match(report, /Renault/)
  assert.match(report, /Clio/)
  assert.match(report, /2020/)
  assert.match(report.replace(/\s/g, ''), /12345km/)
  assert.ok(report.includes(garage.address))
  assert.ok(!report.includes(row.vehicle_id))
  await buyer.locator('input[type=file]').setInputFiles({ name: 'preuve.pdf', mimeType: 'application/pdf', buffer: Buffer.from(proof) })
  await buyer.locator('.vh-check button').filter({ hasText: /Vérifier|Comparer/i }).first().click()
  await buyer.getByText('L’empreinte du fichier correspond à celle de l’intervention.', { exact: true }).waitFor()
  db.prepare('UPDATE VEHICLES SET plate_commitment=? WHERE public_id=?').run(sha256(toUtf8Bytes('engagement différent')), row.public_id)
  await buyer.goto(origin + '/search')
  await buyer.getByPlaceholder('Exemple : 230TUN2384').fill('230TUN2384')
  await buyer.getByRole('button', { name: 'Rechercher le véhicule' }).click()
  await buyer.getByText('Intégrité de l’association de matricule non vérifiée.', { exact: true }).waitFor()
  assert.equal(new URL(buyer.url()).pathname, '/search')
  await operator.goto(origin + '/admin/vehicles')
  await table.getByRole('button', { name: 'Supprimer' }).click()
  await dialog.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await operator.getByText('Aucun véhicule enregistré.', { exact: true }).waitFor()
  await buyer.goto(origin + '/vehicle/' + row.public_id)
  await buyer.getByText('Aucun véhicule trouvé', { exact: true }).waitFor()
  assert.equal(await registry.getMaintenanceCount(row.vehicle_id), 1n)
})
