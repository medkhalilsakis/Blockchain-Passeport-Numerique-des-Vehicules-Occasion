import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ContractFactory, JsonRpcProvider, ZeroAddress } from 'ethers';

// Les tests utilisent exclusivement un port éphémère, un contrat neuf et une base SQLite temporaire.
export async function startPlateNetwork(t) {
  const portFinder = createServer().listen(0, '127.0.0.1');
  await once(portFinder, 'listening');
  const { port } = portFinder.address();
  await new Promise(resolve => portFinder.close(resolve));
  const chain = new URL('../../blockchain/', import.meta.url);
  const node = spawn(process.execPath, ['node_modules/hardhat/dist/src/cli.js', 'node', '--hostname', '127.0.0.1', '--port', String(port)],
    { cwd: fileURLToPath(chain), stdio: 'ignore', windowsHide: true });
  const rpc = 'http://127.0.0.1:' + port;
  const provider = new JsonRpcProvider(rpc, 31337, { staticNetwork: true, cacheTimeout: -1 });
  t.after(() => { provider.destroy(); node.kill(); });
  for (let attempt = 0; ; attempt++) {
    try { if (await provider.send('eth_chainId', []) === '0x7a69') break; }
    catch (error) { if (node.exitCode !== null || attempt >= 70) throw error; }
    await delay(150);
  }
  const admin = await provider.getSigner(0);
  const garage = await provider.getSigner(1);
  const artifact = JSON.parse(await readFile(new URL('artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json', chain), 'utf8'));
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, admin);
  const registry = await factory.deploy(ZeroAddress, []);
  await registry.waitForDeployment();
  const temp = await mkdtemp(join(tmpdir(), 'autotrust-plate-test-'));
  Object.assign(process.env, {
    RPC_URL: rpc, CONTRACT_ADDRESS: registry.target, AUTOTRUST_DB_PATH: join(temp, 'test.sqlite'),
    PLATE_LOOKUP_SECRET: randomBytes(32).toString('hex'), PLATE_SALT_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    JWT_SECRET: randomBytes(32).toString('hex'),
  });
  const { default: app } = await import('../app.js');
  const { getDatabase } = await import('../database/connection.js');
  const db = getDatabase();
  t.after(async () => {
    db.close();
    for (const suffix of ['', '-shm', '-wal']) await rm(join(temp, 'test.sqlite' + suffix), { force: true });
    await rmdir(temp);
  });
  return { rpc, provider, admin, garage, registry, app, db };
}
