// Prépare le profil de développement isolé sur la chaîne 31338.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Contract, JsonRpcProvider, Wallet, parseEther } from 'ethers';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const rpc = 'http://127.0.0.1:8547';
const deploymentId = 'ownership-local-v7';
const deployment = '../../blockchain/ignition/deployments/' + deploymentId;
const backendEnv = '../.env.ownership-v7.local';
const database = '../database/ownership-local-v7/autotrust.sqlite';
const provider = new JsonRpcProvider(rpc);
async function setup() {
  const node = await provider.send('hardhat_metadata', []);
  if (node.chainId !== 31338) throw new Error('Le réseau isolé doit utiliser la chaîne 31338.');
  const keysFile = path('../.env.ownership-v7.keys');
  if (!existsSync(keysFile)) {
    if ([backendEnv, database, deployment].some(p => existsSync(path(p)))) {
      throw new Error('Profil isolé existant. Restaurez ses clés avant de continuer.');
    }
    const wallet = Wallet.createRandom();
    const entries = ['JWT_SECRET','PLATE_LOOKUP_SECRET','PLATE_SALT_ENCRYPTION_KEY','TOKEN_ENCRYPTION_KEY']
      .map(key => key+'='+randomBytes(32).toString('hex'));
    entries.push('RELAYER_PRIVATE_KEY='+wallet.privateKey,'RELAYER_ADDRESS='+wallet.address,'INSTANCE_ID='+node.instanceId);
    writeFileSync(keysFile,entries.join('\n')+'\n',{flag:'wx',mode:0o600});
  }
  const keys = dotenv.parse(readFileSync(keysFile));
  if (keys.INSTANCE_ID !== node.instanceId) throw new Error('La chaîne a redémarré. Archivez le profil précédent avant une nouvelle initialisation.');
  const paramsFile = path('../../blockchain/ignition/parameters-ownership-local-v7.json');
  writeFileSync(paramsFile,JSON.stringify({OwnerReview:{relayer:keys.RELAYER_ADDRESS}},null,2)+'\n');
  const signer = await provider.getSigner(0);
  if (await provider.getBalance(keys.RELAYER_ADDRESS) < parseEther('0.01'))
    await (await signer.sendTransaction({to:keys.RELAYER_ADDRESS,value:parseEther('1')})).wait();
  execFileSync(process.execPath,['node_modules/hardhat/dist/src/cli.js','ignition','deploy','ignition/modules/OwnerReview.ts',
    '--network','ownershipLocal','--deployment-id',deploymentId,'--parameters',paramsFile],{
      cwd:path('../../blockchain'),stdio:'inherit',env:{...process.env,HARDHAT_IGNITION_CONFIRM_DEPLOYMENT:'true'}
    });
  const address = JSON.parse(readFileSync(path(deployment + '/deployed_addresses.json')))['VehicleRegistryModule#VehicleRegistry'];
  const registry = new Contract(address,['function registryVersion() view returns(uint256)','function authorizedRelayers(address) view returns(bool)'],provider);
  if (await registry.registryVersion() !== 7n || !await registry.authorizedRelayers(keys.RELAYER_ADDRESS)) throw new Error('Déploiement incomplet.');
  mkdirSync(path('../database/ownership-local-v7'),{recursive:true});
  const settings = {PORT:4002,HOST:'127.0.0.1',CHAIN_ID:31338, RPC_URL:rpc,CONTRACT_ADDRESS:address,START_BLOCK:0,
    FRONTEND_BASE_URL:'http://localhost:5175', AUTOTRUST_DB_PATH:path(database),
    AUTOTRUST_UPLOAD_DIR:path('../uploads/ownership-local-v7'),
    TWILIO_ACCOUNT_SID:'',LEGACY_CONTRACT_ADDRESS:''};
  const env = Object.entries(settings).map(([key,value])=>key+'='+value).join('\n')+'\n';
  if (!existsSync(path(backendEnv))) writeFileSync(path(backendEnv),env,{mode:0o600,flag:'wx'});
  if (!existsSync(path('../../frontend/.env.ownership-v7.local'))) writeFileSync(path('../../frontend/.env.ownership-v7.local'),'VITE_CHAIN_ID=31338\nVITE_RPC_URL='+rpc+
    '\nVITE_CONTRACT_ADDRESS='+address+'\nVITE_API_BASE_URL=http://localhost:4002/api/v1\nVITE_LEGACY_CONTRACT_ADDRESS=\n');
  console.log('Registre v7',address,'· réseau',node.chainId,'· relais autorisé',keys.RELAYER_ADDRESS);
}
try { await setup(); } finally { provider.destroy(); }
