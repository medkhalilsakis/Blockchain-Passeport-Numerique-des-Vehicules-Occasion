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
  const operator = await browser.newPage()
  await operator.addInitScript(({ rpc, address }) => {
    window.ethereum = { isMetaMask: true, selectedAddress: address, on() {}, removeListener() {},
      async request({ method, params = [] }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [address]
        const reply = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }) })
        const response = await reply.json()
        if (response.error) throw Object.assign(new Error(response.error.message), response.error)
        return response.result
      } }
  }, { rpc, address: admin.address })
  await operator.goto(origin + '/login')
  await operator.getByRole('button', { name: 'Connecter MetaMask' }).click()
  await operator.waitForURL('**/admin')
  await operator.goto(origin + '/admin/vehicles/new')
  for (const [name, value] of Object.entries({ registrationNumber: '230TUN2384', brand: 'Renault', model: 'Clio', year: '2021' })) {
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
  await (await registry.authorizeGarage(garage.address)).wait()
  const proof = 'Facture de test'
  await (await registry.connect(garage).addMaintenance(row.vehicle_id, 12345, 0, sha256(toUtf8Bytes(proof)))).wait()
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
})
