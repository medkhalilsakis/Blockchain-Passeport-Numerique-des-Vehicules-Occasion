import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ContractFactory, JsonRpcProvider, Wallet, ZeroAddress } from 'ethers';

// Les tests utilisent exclusivement un port éphémère, un contrat neuf et une base SQLite temporaire.
export async function startLocalRegistry(t, chainId = 31337) {
  const portFinder = createServer().listen(0, '127.0.0.1');
  await once(portFinder, 'listening');
  const { port } = portFinder.address();
  await new Promise(resolve => portFinder.close(resolve));
  const chain = new URL('../../blockchain/', import.meta.url);
  const node = spawn(process.execPath, ['node_modules/hardhat/dist/src/cli.js', 'node', ...(chainId===31338 ? ['--network','ownershipNode'] : []), '--hostname', '127.0.0.1', '--port', String(port)],
    { cwd: fileURLToPath(chain), stdio: 'ignore', windowsHide: true });
  const rpc = 'http://127.0.0.1:' + port;
  const provider = new JsonRpcProvider(rpc, chainId, { staticNetwork: true, cacheTimeout: -1 });
  t.after(() => { provider.destroy(); node.kill(); });
  for (let attempt = 0; ; attempt++) {
    try { if (BigInt(await provider.send('eth_chainId', [])) === BigInt(chainId)) break; }
    catch (error) { if (node.exitCode !== null || attempt >= 70) throw error; }
    if (attempt >= 70) throw new Error("Le nœud de test utilise un autre chain ID.");
    await delay(150);
  }
  const admin = await provider.getSigner(0);
  const garage = await provider.getSigner(1);
  const owner = await provider.getSigner(2);
  const artifact = JSON.parse(await readFile(new URL('artifacts/contracts/VehicleRegistry.sol/VehicleRegistry.json', chain), 'utf8'));
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, admin);
  const registry = await factory.deploy(ZeroAddress, []);
  await registry.waitForDeployment();
  return { rpc, provider, admin, garage, owner, registry };
}

export async function startPlateNetwork(t, chainId = 31337) {
  const { rpc, provider, admin, garage, owner, registry } = await startLocalRegistry(t,chainId);
  const relayer=Wallet.createRandom().connect(provider);
  await provider.send('hardhat_setBalance',[relayer.address,'0x56bc75e2d63100000']);
  await (await registry.setRelayer(relayer.address,true)).wait();
  const temp = await mkdtemp(join(tmpdir(), 'autotrust-plate-test-'));
  Object.assign(process.env, {
    CHAIN_ID:String(chainId), INSTANCE_ID:'', AUTOTRUST_UPLOAD_DIR:join(temp,'uploads'), START_BLOCK:'0',
    SMTP_URL: '', SMTP_FROM: '', TWILIO_ACCOUNT_SID:'', FRONTEND_BASE_URL:'http://localhost:5173',
    RELAYER_PRIVATE_KEY:relayer.privateKey, RELAYER_ADDRESS:relayer.address, TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('hex'),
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
    await rm(join(temp,'uploads'),{recursive:true,force:true});
    await rmdir(temp);
  });
  return { rpc, provider, admin, garage, owner, registry, relayer, app, db };
}
