import { rpcUrl } from '../config/ethereum.js';
import { HttpError } from '../middleware/errorHandler.js';
import { readRegistry } from '../services/contractService.js';
import { getRelayerWallet } from '../services/relayerService.js';

try {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(URL.parse(rpcUrl)?.hostname)) {
    throw new Error('Cette commande utilise un nœud Hardhat local. Vérifiez RPC_URL.');
  }

  await readRegistry(async (registry, provider) => {
    try {
      const node = await provider.send('hardhat_metadata', []);
      if (!node?.instanceId) throw new HttpError(503, 'Le RPC configuré doit être un nœud Hardhat.');

      const { address } = getRelayerWallet(provider);
      if (await registry.authorizedRelayers(address)) {
        console.log(`Relais ${address} déjà autorisé sur ${registry.target}.`);
        return;
      }

      const admin = await registry.admin();
      const signer = (await provider.listAccounts()).find(account => account.address === admin);
      if (!signer) {
        throw new HttpError(503, `Le compte administrateur ${admin} doit pouvoir signer sur le nœud Hardhat.`);
      }
      const transaction = await registry.connect(signer).setRelayer(address, true);
      const receipt = await transaction.wait(1, 30_000);
      if (receipt?.status !== 1 || !(await registry.authorizedRelayers(address))) {
        throw new HttpError(503, 'Le registre n’a pas confirmé l’autorisation du relais.');
      }
      console.log(`Relais ${address} autorisé sur ${registry.target}. Transaction ${receipt.hash}`);
    } finally {
      provider.destroy();
    }
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
