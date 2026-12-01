import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { Contract, FetchRequest, getAddress, JsonRpcProvider } from 'ethers';
import { chainId, rpcUrl } from '../config/ethereum.js';

const abi = [
  'event VehicleRegistered(bytes32 indexed vehicleId,bytes32 indexed plateCommitment,address indexed registeredBy,uint256 timestamp)',
  'function getVehicleInfo(bytes32) view returns(bool exists,uint256 lastMileage,uint256 recordCount,bytes32 plateCommitment)',
];

async function verify() {
  const path = process.env.AUTOTRUST_DB_PATH || fileURLToPath(new URL('../database/autotrust.sqlite', import.meta.url));
  const db = new Database(path, { readonly: true, fileMustExist: true });
  const rpc = new FetchRequest(process.argv[2] || rpcUrl);
  rpc.timeout = 5000;
  const provider = new JsonRpcProvider(rpc, chainId, { staticNetwork: true, cacheTimeout: -1 });
  try {
    const actual = BigInt(await provider.send('eth_chainId', []));
    if (actual !== BigInt(chainId)) throw new Error('Chain ID incompatible : ' + actual);
    const rows = db.prepare(`SELECT v.vehicle_id,v.registry_address,v.plate_commitment,v.transaction_hash,e.block_hash
      FROM VEHICLES v LEFT JOIN BLOCKCHAIN_EVENTS e ON e.transaction_hash=v.transaction_hash
        AND e.contract_address=v.registry_address AND e.event_name='VehicleRegistered'
        AND json_extract(e.args_json,'$.vehicleId')=v.vehicle_id AND e.chain_id=?
      WHERE v.status='confirmed' ORDER BY v.created_at,v.vehicle_id`).all(chainId);
    if (!rows.length) throw new Error('Aucune fiche confirmée à comparer dans cette base.');
    let matches = 0;
    for (const row of rows) {
      const contract = new Contract(getAddress(row.registry_address), abi, provider);
      const receipt = await provider.getTransactionReceipt(row.transaction_hash);
      let result = 'reçu absent';
      if (receipt) {
        const topics = await contract.filters.VehicleRegistered(row.vehicle_id, row.plate_commitment).getTopicFilter();
        const event = receipt.logs.some(log => log.address === contract.target && topics.every((topic, i) => log.topics[i] === topic));
        const canonical = await provider.getBlock(receipt.blockNumber);
        if (receipt.status !== 1 || !event || canonical?.hash !== receipt.blockHash ||
            (row.block_hash && receipt.blockHash !== row.block_hash)) {
          result = 'reçu ou bloc différent de la preuve attendue';
        } else {
          const info = await contract.getVehicleInfo(row.vehicle_id);
          if (info.exists && info.plateCommitment === row.plate_commitment) { matches++; result = 'preuve vérifiée'; }
          else result = 'engagement différent dans le registre';
        }
      }
      console.log(`${row.transaction_hash}  ${result}`);
    }
    console.log(`${matches}/${rows.length} passeports confirmés vérifiés sur ce RPC (chain ID ${actual}).`);
    if (matches !== rows.length) process.exitCode = 1;
  } finally { db.close(); provider.destroy(); }
}

verify().catch(error => {
  // Les erreurs du transport peuvent inclure une URL de RPC privée.
  console.error('Vérification interrompue.', error.code || (error instanceof TypeError ? 'Configuration invalide.' : error.message));
  process.exitCode = 2;
});
