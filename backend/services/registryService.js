import { HttpError } from '../middleware/errorHandler.js';
import { getGarageAuthorization, getTransactionEvents } from './contractService.js';

export { getAdmin as getRegistryAdmin } from './contractService.js';

export async function findRegistryEvent(transactionHash, subject, names) {
  const events = await getTransactionEvents(transactionHash);
  const event = events.findLast(item => names.includes(item.name) && item.args[0] === subject);
  if (!event) throw new HttpError(422, 'Événement attendu absent du registre pour cet identifiant.');
  return event;
}

export async function getGarageSnapshot(walletAddress) {
  const { block, authorized } = await getGarageAuthorization(walletAddress);
  return { block, status: authorized ? 'authorized' : 'revoked' };
}
