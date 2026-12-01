import { writeFile } from 'node:fs/promises'
import { Contract, getAddress, JsonRpcProvider } from 'ethers'

const [previous, destination] = process.argv.slice(2)
if (!previous || !destination) throw new Error('Usage : node scripts/prepare-owner-deployment.mjs <ancien registre> <fichier JSON neuf>')
const provider = new JsonRpcProvider('http://127.0.0.1:8545')
try {
  if ((await provider.getNetwork()).chainId !== 31337n) throw new Error('Réseau Hardhat local requis.')
  const previousRegistry = getAddress(previous)
  const registry = new Contract(previousRegistry, [
    'event GarageAuthorized(address indexed garage)', 'function authorizedGarages(address) view returns(bool)',
    'function admin() view returns(address)',
  ], provider)
  const head = await provider.getBlockNumber()
  const admin = await registry.admin({ blockTag: head })
  const candidates = new Set()
  for (let from = 0; from <= head; from += 2000) {
    for (const log of await registry.queryFilter('GarageAuthorized', from, Math.min(head, from + 1999))) {
      candidates.add(log.args.garage)
    }
  }
  const migratingGarages = []
  for (const garage of candidates) {
    if (await registry.authorizedGarages(garage, { blockTag: head })) migratingGarages.push(garage)
  }
  await writeFile(destination, JSON.stringify({ VehicleRegistryOwnersModule: { previousRegistry, migratingGarages } }, null, 2), { flag: 'wx' })
  console.log('Compte de déploiement requis :', admin, '· Garages agréés au bloc', head, ':', migratingGarages.length)
} finally {
  provider.destroy()
}
