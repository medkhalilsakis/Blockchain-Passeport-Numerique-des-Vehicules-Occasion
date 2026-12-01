import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { sha256, toUtf8Bytes } from 'ethers'
import { startLocalRegistry, startPlateNetwork } from '../../backend/test-support/plateNetwork.js'

test('réservation signée, reprise, recherche publique et justificatif vérifiable', { timeout: 100000 }, async t => {
  const { app, admin, garage, owner, registry, rpc, db, provider } = await startPlateNetwork(t,31338)
  const other = await startLocalRegistry(t,31338)
  await (await other.registry.authorizeGarage(other.garage.address)).wait()
  const otherNonce = await other.provider.getTransactionCount(admin.address)
  app.set('trust proxy', 'loopback')
  const api = app.listen(0, '127.0.0.1')
  await once(api, 'listening')
  t.after(() => { api.closeAllConnections(); api.close() })
  const frontend = fileURLToPath(new URL('..', import.meta.url))
  const vite = await createServer({ root: frontend, configFile: false, plugins: [react()], logLevel: 'error',
    define: { 'import.meta.env.VITE_CHAIN_ID': JSON.stringify('31338'), 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1'),
      'import.meta.env.VITE_RPC_URL': JSON.stringify(rpc), 'import.meta.env.VITE_CONTRACT_ADDRESS': JSON.stringify(registry.target) },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [frontend, fileURLToPath(new URL('../../shared', import.meta.url))] },
      proxy: { '/api': 'http://127.0.0.1:' + api.address().port } } })
  await vite.listen()
  t.after(() => vite.close())
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  process.env.FRONTEND_BASE_URL=origin
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  let clients = 0
  async function newClient() {
    const page = await browser.newPage()
    // Chaque utilisateur simulé possède son propre quota de requêtes.
    const address = '192.0.2.' + (++clients)
    await page.route(origin + '/api/v1/**', route => route.continue({
      headers: { ...route.request().headers(), 'x-forwarded-for': address },
    }))
    return page
  }
  const installWallet = (page, address) => page.addInitScript(({ rpc, address }) => {
    window.ethereum = { isMetaMask: true, selectedAddress: address, on() {}, removeListener() {},
      async request({ method, params = [] }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [address]
        if (window.missingHardhat && method === 'eth_chainId') return '0x1'
        if (window.missingHardhat && method === 'wallet_switchEthereumChain') throw Object.assign(new Error('Unknown chain'), { code: 4902 })
        if (window.missingHardhat && method === 'wallet_addEthereumChain') {
          window.addedNetwork = params[0]
          window.missingHardhat = false
          return null
        }
        if (window.networkProposal && method === 'wallet_addEthereumChain') {
          window.proposedRpc = params[0].rpcUrls[0]
          if (window.networkProposal === 'reject') throw Object.assign(new Error('User rejected'), { code: 4001 })
          if (window.networkProposal === 'accept') window.walletRpc = window.proposedRpc
          return null
        }
        if (method==='eth_signTypedData_v4' && window.refuseSignature) throw Object.assign(new Error('User rejected'),{code:4001})
        if (location.pathname.startsWith('/owner/requests/') && ['eth_sendTransaction','eth_sendRawTransaction','personal_sign'].includes(method))
          throw new Error('Unexpected owner transaction or login')
        if (window.ignoreBlockTag && method === 'eth_getCode' && typeof params[1] === 'object') params = [params[0], 'latest']
        const reply = await fetch(window.walletRpc || rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }) })
        const response = await reply.json()
        if (response.error) throw Object.assign(new Error(response.error.message), response.error)
        if (window.differentBlock && method === 'eth_getBlockByNumber' && params[0] === window.staleHeight && response.result) {
          return { ...response.result, hash: window.differentBlock }
        }
        if (window.staleLatest && method === 'eth_getBlockByNumber' && params[0] === 'latest' && response.result) {
          return { ...response.result, hash: window.differentBlock }
        }
        if (window.staleParent && method === 'eth_getBlockByNumber' && params[0] === 'pending' && response.result) {
          return { ...response.result, parentHash: window.staleParent }
        }
        return response.result
      } }
  }, { rpc, address })
  const operator = await newClient()
  await installWallet(operator, admin.address)
  await operator.goto(origin + '/login')
  await operator.evaluate(() => { window.missingHardhat = true })
  await operator.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await operator.waitForURL('**/admin')
  const added = await operator.evaluate(() => window.addedNetwork)
  assert.equal(added.chainId, '0x7a6a')
  assert.deepEqual(added.rpcUrls, [rpc])
  await operator.goto(origin + '/admin/vehicles/new')
  for (const [name, value] of Object.entries({ registrationNumber: '230TUN2384', brand: 'Renault', model: 'Clio', year: '2021', ownerWallet:owner.address,ownerEmail:'titulaire@example.invalid',ownerName:'Titulaire essai' })) {
    await operator.locator('[name=' + name + ']').fill(value)
  }
  await operator.locator('[name=verified]').check()
  const register = operator.getByRole('button', { name: 'Enregistrer sur la blockchain' })
  const nonceBeforeRegistration = await provider.getTransactionCount(admin.address)
  const ownerField = operator.getByRole('textbox', { name: /Adresse publique du propriétaire/ })
  await ownerField.fill((await provider.getBlock(1)).hash)
  await register.click()
  await operator.getByText(/Cette valeur contient 64 caractères après 0x/).waitFor()
  assert.equal(await ownerField.getAttribute('aria-invalid'), 'true')
  assert.equal(db.prepare('SELECT count(*) FROM VEHICLES').pluck().get(), 0)
  assert.equal(await provider.getTransactionCount(admin.address), nonceBeforeRegistration)
  await ownerField.fill(owner.address)
  const otherHash = sha256(toUtf8Bytes('autre historique de test'))
  await operator.evaluate(url => { window.walletRpc = url }, other.rpc)
  await register.click()
  await operator.locator('.vr-error').filter({ hasText: 'MetaMask ne confirme pas le bloc' }).waitFor()
  assert.ok((await operator.locator('.vr-error').innerText()).includes(rpc))
  const configure = operator.getByRole('button', { name: 'Configurer le réseau dans MetaMask' })
  await operator.getByText(/Comparer les empreintes du bloc/).click()
  await operator.getByText((await other.provider.getBlock(await provider.getBlockNumber())).hash, { exact: true }).waitFor()
  await operator.evaluate(() => { window.networkProposal = 'reject' })
  await configure.click()
  await operator.getByRole('alert').getByText('Demande refusée dans MetaMask.').waitFor()
  await operator.evaluate(() => { window.networkProposal = 'keep' })
  await configure.click()
  const retry = operator.getByRole('button', { name: 'Revérifier le réseau' })
  await retry.waitFor()
  assert.equal(await operator.evaluate(() => window.proposedRpc), rpc)
  assert.equal(db.prepare('SELECT count(*) FROM VEHICLES').pluck().get(), 0)
  assert.equal(await other.provider.getTransactionCount(admin.address), otherNonce)
  await operator.route('**/blockchain/status', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), blockHash: otherHash } })
  }, { times: 1 })
  await retry.click()
  await operator.locator('.vr-error').filter({ hasText: 'Le backend et le frontend' }).waitFor()
  assert.equal(db.prepare('SELECT count(*) FROM VEHICLES').pluck().get(), 0)
  assert.equal(await provider.getTransactionCount(admin.address), nonceBeforeRegistration)
  const confirmUrl = '**/vehicles/reservations/*/confirm'
  await operator.route(confirmUrl, route => route.abort(), { times: 1 })
  const staleHeight = await provider.send('eth_blockNumber', [])
  await operator.evaluate(([height, hash]) => { window.staleHeight = height; window.differentBlock = hash }, [staleHeight, otherHash])
  await operator.evaluate(() => {
    delete window.walletRpc
    window.ignoreBlockTag = true
    window.staleLatest = true
    window.staleParent = window.differentBlock
  })
  await register.click()
  await operator.locator('.vr-error').filter({ hasText: 'MetaMask ne confirme pas le bloc' }).waitFor()
  assert.equal(await provider.getTransactionCount(admin.address), nonceBeforeRegistration)
  await operator.evaluate(url => { window.walletRpc = url; window.networkProposal = 'accept'; delete window.staleParent }, other.rpc)
  await configure.click()
  await operator.getByRole('button', { name: 'Synchroniser la fiche' }).waitFor()
  assert.equal(await operator.evaluate(() => window.walletRpc), rpc)
  assert.equal(await provider.getTransactionCount(admin.address), nonceBeforeRegistration + 1)
  assert.equal(await operator.locator('[name=ownerName]').inputValue(), 'Titulaire essai')
  assert.equal(await operator.evaluate(() => JSON.stringify(sessionStorage).includes('titulaire@example.invalid')), false)
  const nonce = await provider.getTransactionCount(admin.address)
  await operator.getByRole('button', { name: 'Synchroniser la fiche' }).click()
  await operator.locator('.vr-success').waitFor()
  assert.equal(await provider.getTransactionCount(admin.address), nonce)
  const row = db.prepare("SELECT * FROM VEHICLES WHERE status='confirmed'").get()
  assert.ok(row)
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
  await table.getByRole('button', { name: 'Propriétaire' }).click()
  await dialog.getByText(owner.address,{exact:true}).waitFor()
  await dialog.getByRole('button',{name:'Annuler'}).click()
  const holder=await newClient()
  await installWallet(holder,owner.address)
  await holder.setViewportSize({width:390,height:844})
  await table.getByRole('link', { name: 'Ouvrir le passeport de Renault Clio' }).click()
  await operator.waitForURL('**/vehicle/' + row.public_id)
  await operator.goto(origin+'/admin/garages/nouveau')
  const garageDialog = operator.getByRole('dialog')
  for (const [field,value] of Object.entries({name:'Atelier essai',street:'12 rue Atelier',city:'Tunis',walletAddress:garage.address,notes:'Note interne de test'})) {
    await garageDialog.locator('[name='+field+']').fill(value)
  }
  await garageDialog.getByRole('button',{name:'Autoriser le garage'}).click()
  const garageTable = operator.getByRole('table',{name:'Garages, autorisations et actions'})
  await garageTable.getByText('Autorisé',{exact:true}).waitFor()
  assert.equal(await registry.authorizedGarages(garage.address),true)
  const ethereumStatus = garageTable.locator('td[data-label="Statut Ethereum"]')
  await ethereumStatus.getByRole('button',{name:'Désactiver Atelier essai sur Ethereum'}).click()
  await garageDialog.getByRole('button',{name:'Confirmer la désactivation'}).click()
  await garageTable.getByText('Désactivé',{exact:true}).waitFor()
  assert.equal(await registry.authorizedGarages(garage.address),false)
  await ethereumStatus.getByRole('button',{name:'Autoriser Atelier essai sur Ethereum'}).click()
  await garageDialog.getByRole('button',{name:'Autoriser le garage'}).click()
  await garageTable.getByText('Autorisé',{exact:true}).waitFor()
  const publicGarages = await (await operator.request.get(origin+'/api/v1/garages')).json()
  assert.equal(publicGarages.some(g=>Object.hasOwn(g,'notes')),false)
  await operator.goto(origin+'/admin')
  await operator.getByLabel('Rechercher un garage').fill('Tunis')
  await garageTable.getByText('Atelier essai').waitFor()
  await table.getByRole('cell',{name:'Titulaire essai',exact:true}).waitFor()
  const {syncFinalizedEvents}=await import('../../backend/services/blockchainListener.js')
  assert.equal(await registry.vehicleOwners(row.vehicle_id),owner.address)
  await holder.goto(origin+'/login')
  await holder.getByRole('button',{name:'Connecter MetaMask'}).click()
  await holder.waitForURL('**/owner')
  await holder.getByRole('heading',{name:'Mes véhicules'}).waitFor()
  await holder.getByText('Aucune intervention à examiner.',{exact:true}).waitFor()
  assert.ok(await holder.evaluate(()=>sessionStorage.getItem('autotrust.jwt')))
  assert.ok(await holder.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await holder.getByRole('link', { name: 'Mes coordonnées' }).click()
  const email = holder.getByRole('textbox', { name: 'Email', exact: true })
  await email.waitFor()
  assert.equal(await email.inputValue(), 'titulaire@example.invalid')
  await email.fill('actualise@example.invalid')
  await holder.getByLabel('Téléphone avec indicatif').fill('+216 20 000 000')
  await holder.getByLabel('Rue et numéro').fill('5 rue du Parc')
  await holder.getByLabel('Ville', { exact: true }).fill('Tunis')
  await holder.getByLabel('Code postal').fill('1000')
  await holder.getByRole('button', { name: 'Enregistrer mes coordonnées' }).click()
  await holder.getByText('Coordonnées enregistrées.', { exact: true }).waitFor()
  assert.ok(await holder.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await holder.reload()
  await email.waitFor()
  assert.equal(await email.inputValue(), 'actualise@example.invalid')
  assert.equal(await holder.getByLabel('Rue et numéro').inputValue(), '5 rue du Parc')
  await holder.getByRole('link', { name: 'Mes véhicules' }).click()
  await operator.goto(origin+'/admin/vehicles')
  await table.getByRole('cell',{name:'Titulaire essai'}).waitFor()
  await table.getByRole('cell',{name:owner.address,exact:true}).waitFor()
  const proof = 'Facture de test'
  const documentHash = sha256(toUtf8Bytes(proof))
  const maintenance = await registry.connect(garage).submitMaintenance(row.vehicle_id, 12345, 0, documentHash)
  const mined = await maintenance.wait()
  await syncFinalizedEvents()
  async function openOwnerReview() {
    await holder.goto(origin+'/owner')
    await holder.getByRole('link',{name:'Examiner l’intervention'}).click()
    await holder.waitForURL('**/owner/requests/*')
    return holder.url()
  }
  const firstLink = await openOwnerReview()
  const wrong=await newClient()
  await installWallet(wrong,garage.address)
  await wrong.goto(firstLink)
  await wrong.waitForURL('**/login')
  await wrong.getByRole('button',{name:'Connecter MetaMask'}).click()
  await wrong.waitForURL('**/garage')
  await wrong.goto(firstLink)
  await wrong.waitForURL('**/access-denied')
  await wrong.close()
  await holder.getByText('230TUN2384',{exact:true}).waitFor()
  assert.ok(await holder.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await holder.evaluate(()=>{window.refuseSignature=true})
  const approve=holder.getByRole('button',{name:'Confirmer l’intervention'})
  await approve.click()
  await holder.getByText('Demande refusée dans MetaMask.',{exact:true}).waitFor()
  assert.equal((await registry.getMaintenanceRecord(row.vehicle_id,0)).status,0n)
  await holder.evaluate(()=>{window.refuseSignature=false})
  await approve.click()
  await holder.getByText('Transaction confirmée',{exact:true}).waitFor()
  const workshop = await newClient()
  await installWallet(workshop, garage.address)
  await workshop.goto(origin + '/login')
  await workshop.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await workshop.waitForURL('**/garage')
  await workshop.getByRole('link',{name:'Rechercher un véhicule'}).click()
  await workshop.getByLabel('Matricule tunisienne').fill('230TUN2384')
  await workshop.getByRole('button',{name:'Rechercher'}).click()
  await workshop.getByRole('link',{name:'Ajouter une intervention'}).click()
  assert.equal(await workshop.locator('[name=registrationNumber]').inputValue(),'230TUN2384')
  await workshop.getByRole('link',{name:'Historique',exact:true}).click()
  await workshop.getByRole('heading',{name:'Historique des interventions'}).waitFor()
  const job = { garage: garage.address, vehicleId: row.vehicle_id, public_id: row.public_id, documentHash,
    documentId: crypto.randomUUID(), description: proof, mileage: '12345', lastMileage: '0', recordCount: '0',
    maintenanceType: 0, filename: 'preuve.pdf', fromBlock: mined.blockNumber - 1, nonce: maintenance.nonce, logIndex: 0 }
  const key = 'autotrust.maintenance.31338.' + registry.target + '.' + garage.address
  await workshop.route(origin + '/__restore-draft', route => route.fulfill({ contentType: 'text/html', body: '<title>Reprise du brouillon</title>' }))
  async function restoreAttempt(transactionHash, fields = {}) {
    // Quitter le formulaire avant d'injecter le brouillon évite que sa relecture en cours le remplace.
    await workshop.goto(origin + '/__restore-draft')
    await workshop.evaluate(([key, draft]) => sessionStorage.setItem(key, JSON.stringify(draft)),
      [key, { ...job, transactionHash, ...fields }])
    await workshop.goto(origin + '/garage/maintenance/new')
  }
  const success = workshop.getByRole('heading', { name: 'Déclaration enregistrée sur Ethereum', exact: true })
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
    const reverted = await registry.connect(garage).submitMaintenance(row.vehicle_id, 1, 0, documentHash, { gasLimit: 250000 })
    await restoreAttempt(reverted.hash, { nonce: reverted.nonce, mileage: '1' })
    await workshop.getByRole('heading', { name: 'Transaction en attente' }).waitFor()
    await provider.send('evm_mine', [])
    assert.equal((await provider.getTransactionReceipt(reverted.hash)).status, 0)
    await workshop.getByRole('button', { name: 'Vérifier le reçu', exact: true }).click()
    await workshop.getByRole('heading', { name: 'Transaction échouée sur Ethereum' }).waitFor()
    assert.equal(await success.count(), 0)
    await workshop.getByText(reverted.hash, { exact: true }).waitFor()
    await workshop.getByRole('button', { name: 'Revenir à la signature' }).click()
    await workshop.getByRole('button', { name: 'Signer la déclaration avec MetaMask' }).waitFor()
    assert.equal(await provider.getTransactionCount(garage.address), nonceBefore + 1)
  } finally { await provider.send('evm_setAutomine', [true]) }
  // Le réseau de test est isolé. Simuler la disparition d'un bloc après une vraie signature.
  const snapshot = await provider.send('evm_snapshot', [])
  try {
    await workshop.getByRole('button', { name: 'Changer de justificatif' }).click()
    await workshop.getByRole('button', { name: 'Retour', exact: true }).click()
    await workshop.getByLabel('Kilométrage actuel (km)').fill('12500')
    await workshop.getByRole('button', { name: 'Continuer' }).click()
    const pdf = Buffer.from('%PDF-1.4\nRévision privée\n%%EOF')
    await workshop.locator('input[type=file]').setInputFiles({ name: 'visite.pdf', mimeType: 'application/pdf', buffer: pdf })
    await workshop.getByRole('button', { name: 'Transmettre le justificatif' }).click()
    await workshop.getByRole('button', { name: 'Signer la déclaration avec MetaMask' }).click()
    await success.waitFor()
    await syncFinalizedEvents()
    assert.ok(db.prepare('SELECT id FROM DOCUMENTS WHERE document_hash=?').get(sha256(pdf)))
    await openOwnerReview()
    const fileDownload=holder.waitForEvent('download')
    await holder.getByRole('button',{name:'Consulter le justificatif'}).click()
    assert.equal((await fileDownload).suggestedFilename(),'justificatif.pdf')
    await approve.click()
    await holder.getByText('Confirmée par le propriétaire',{exact:true}).waitFor()
    const pendingTx=await registry.connect(garage).submitMaintenance(row.vehicle_id,13000,2,documentHash)
    await pendingTx.wait();await syncFinalizedEvents()
    await openOwnerReview()
    await holder.getByRole('button',{name:'Contester l’intervention'}).click()
    await holder.getByLabel('Motif de contestation').fill('Kilométrage contesté')
    await holder.getByRole('button',{name:'Signer la contestation'}).click()
    await holder.getByText('Contestée par le propriétaire',{exact:true}).waitFor()
    const viewer=await newClient()
    await viewer.goto(origin+'/vehicle/'+row.public_id)
    await viewer.locator('.vh-timeline').getByText('Contestée par le propriétaire',{exact:true}).waitFor()
    assert.ok(!(await viewer.locator('main').innerText()).includes('titulaire@example.invalid'))
    assert.equal((await registry.getVehicleInfo(row.vehicle_id)).lastMileage,12500n)
    await viewer.close()
    const signedHash = await workshop.locator('.am-chain code').first().textContent()
    assert.equal((await provider.getTransactionReceipt(signedHash)).status, 1)
    assert.equal(await registry.getMaintenanceCount(row.vehicle_id), 3n)
    await workshop.getByRole('link', { name: 'Tableau de bord', exact: true }).last().click()
  } finally { await provider.send('evm_revert', [snapshot]) }
  await workshop.getByRole('link', { name: 'Ajouter une intervention' }).click()
  await workshop.getByRole('heading', { name: 'Transaction introuvable sur Hardhat Local' }).waitFor()
  assert.equal(await success.count(), 0)
  await workshop.close()
  const buyer = await newClient()
  await buyer.goto(origin + '/search')
  assert.equal(await buyer.evaluate(() => typeof window.ethereum), 'undefined')
  await buyer.getByText('Consulter les garages du registre').click()
  await buyer.getByText('Atelier essai',{exact:true}).waitFor()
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
  db.prepare('UPDATE VEHICLES SET plate_commitment=? WHERE public_id=?').run(row.plate_commitment, row.public_id)
  await operator.goto(origin + '/admin/vehicles/new')
  await operator.getByRole('button', { name: 'Enregistrer un autre véhicule' }).click()
  await operator.getByText(/Propriétaire existant · coordonnées en lecture seule/).waitFor()
  assert.equal(await operator.getByRole('textbox', { name: /Adresse publique du propriétaire/ }).inputValue(), owner.address)
  for (const [label, value] of [
    ['Nom du propriétaire', 'Titulaire essai'],
    ['Email du propriétaire', 'actualise@example.invalid'],
    ['Adresse postale', '5 rue du Parc, 1000 Tunis'],
  ]) {
    const field = operator.getByRole('textbox', { name: label, exact: true })
    assert.equal(await field.inputValue(), value)
    assert.equal(await field.getAttribute('readonly'), '')
  }
  for (const [name, value] of Object.entries({ registrationNumber: '205TUN8402', brand: 'Peugeot', model: '208', year: '2022' })) {
    await operator.locator('[name=' + name + ']').fill(value)
  }
  await operator.locator('[name=verified]').check()
  await register.click()
  await operator.locator('.vr-success').waitFor()
  await holder.goto(origin + '/owner')
  await holder.getByRole('heading', { name: 'Renault Clio' }).waitFor()
  await holder.getByRole('heading', { name: 'Peugeot 208' }).waitFor()
  assert.equal(db.prepare('SELECT COUNT(*) FROM OWNERS').pluck().get(), 1)

  await operator.goto(origin + '/admin/vehicles')
  const originalVehicle = table.getByRole('row').filter({ hasText: 'Renault Clio' })
  await originalVehicle.getByRole('button', { name: 'Supprimer' }).click()
  await dialog.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await originalVehicle.waitFor({ state: 'hidden' })
  const archivedPassport = buyer.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/vehicles/public/' + row.public_id)
  await buyer.goto(origin + '/vehicle/' + row.public_id)
  const archivedResponse = await archivedPassport
  assert.equal(archivedResponse.status(), 404, await archivedResponse.text())
  await buyer.getByText('Aucun véhicule trouvé', { exact: true }).waitFor()
  assert.equal(await registry.getMaintenanceCount(row.vehicle_id), 1n)

  await operator.goto(origin + '/admin/garages')
  await garageTable.getByRole('button', { name: 'Supprimer', exact: true }).click()
  const beforeRemoval = await provider.getTransactionCount(admin.address)
  const deletionPath = '/api/v1/admin/garages/' + garage.address
  await operator.route('**' + deletionPath, route => route.abort(), { times: 1 })
  await garageDialog.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await operator.getByRole('alert').filter({ hasText: 'Enregistrement à vérifier.' }).waitFor()
  await garageTable.getByRole('button', { name: 'Reprendre', exact: true }).waitFor()
  assert.equal(await registry.authorizedGarages(garage.address), false)
  assert.equal(await provider.getTransactionCount(admin.address), beforeRemoval + 1)
  await operator.reload()
  await garageTable.getByRole('button', { name: 'Reprendre', exact: true }).click()
  const retryDeletion = operator.waitForResponse(response =>
    new URL(response.url()).pathname === deletionPath && response.request().method() === 'DELETE')
  await garageDialog.getByRole('button', { name: 'Synchroniser', exact: true }).click()
  const deletionResponse = await retryDeletion
  assert.equal(deletionResponse.status(), 204, deletionResponse.ok() ? undefined : await deletionResponse.text())
  await operator.getByText('Garage supprimé de l’annuaire.', { exact: true }).waitFor()
  assert.equal(await provider.getTransactionCount(admin.address), beforeRemoval + 1)
  await garageTable.getByText('Atelier essai', { exact: true }).waitFor({ state: 'hidden' })
  const directory = await (await operator.request.get(origin + '/api/v1/garages')).json()
  assert.ok(!directory.some(row => row.walletAddress === garage.address))
  assert.equal(await registry.getMaintenanceCount(row.vehicle_id), 1n)
})
