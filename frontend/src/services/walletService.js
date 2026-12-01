import { BrowserProvider, getAddress, isHexString, toQuantity, ZeroHash } from 'ethers'

export const HARDHAT_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 31337)
const chainHex = `0x${HARDHAT_CHAIN_ID.toString(16)}`
let announcedWallet

export function hardhatRpcUrl() {
  const url = import.meta.env.VITE_RPC_URL
  if (!url) throw new Error('VITE_RPC_URL doit désigner le nœud Ethereum local.')
  return url
}

export class WalletBlockError extends Error {
  constructor(blockNumber, expectedHash, observedHash) {
    super(`MetaMask ne confirme pas le bloc ${blockNumber} du registre sur ${hardhatRpcUrl()}. Vérifiez l’URL RPC active dans MetaMask.`)
    this.blockNumber = blockNumber
    this.expectedHash = expectedHash
    this.observedHash = observedHash
  }
}

export async function assertWalletBlock(provider, blockNumber, expectedHash, registry) {
  const height = toQuantity(blockNumber)
  let observedHash
  try {
    const block = await provider.send('eth_getBlockByNumber', [height, false])
    if (isHexString(block?.hash, 32)) observedHash = block.hash
    if (block?.number === height && observedHash === expectedHash) return
  } catch { /* Essayer la référence par hash si le portefeuille ne peut pas lire cette hauteur. */ }
  // Le parent du bloc en préparation confirme le sommet actif, même si MetaMask a gardé « latest » en cache.
  try {
    const pending = await provider.send('eth_getBlockByNumber', ['pending', false])
    if (pending?.parentHash === expectedHash) return
  } catch { /* Certains RPC filtrent le bloc en préparation. */ }
  // Certains portefeuilles gardent un bloc en cache par hauteur après un redémarrage local.
  // Interroger aussi le bloc par hash et exiger son état canonique (EIP-1898).
  try {
    const [exact, code] = await Promise.all([
      provider.send('eth_getBlockByHash', [expectedHash, false]),
      provider.send('eth_getCode', [registry, { blockHash: expectedHash, requireCanonical: true }]),
    ])
    if (exact?.hash === expectedHash && BigInt(exact.number) === BigInt(blockNumber) && isHexString(code) && code.length > 2) {
      // Un intermédiaire qui ignore le paramètre de bloc retournerait aussi le code pour un hash inconnu.
      try { await provider.send('eth_getCode', [registry, { blockHash: ZeroHash, requireCanonical: true }]) }
      catch (error) {
        if (/invalid block tag|invalid block hash|unknown block|block.*not found|header not found/i.test(rpcMessages(error))) return
      }
    }
  } catch { /* Un RPC incompatible ou un bloc inconnu ne fournit pas la preuve attendue. */ }
  throw new WalletBlockError(blockNumber, expectedHash, observedHash)
}

function onAnnouncement({ detail }) {
  if (detail?.info?.rdns === 'io.metamask' && detail.provider?.request) {
    announcedWallet = detail.provider
    window.removeEventListener('eip6963:announceProvider', onAnnouncement)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', onAnnouncement)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
}

function metaMask() {
  const injected = globalThis.window?.ethereum
  return announcedWallet ?? injected?.providers?.find(wallet => wallet.isMetaMask)
    ?? (injected?.isMetaMask ? injected : null)
}

export const isMetaMaskInstalled = () => Boolean(metaMask())

function requireWallet() {
  const wallet = metaMask()
  if (!wallet) throw new Error('Installez ou activez MetaMask dans ce navigateur.')
  return wallet
}

function rpcMessages(error) {
  const errors = new Set([error])
  const messages = []
  for (const entry of errors) {
    if (typeof entry === 'string') {
      messages.push(entry)
    } else if (entry && typeof entry === 'object') {
      if (typeof entry.message === 'string') messages.push(entry.message)
      for (const nested of [entry.info?.error, entry.error, entry.data, entry.originalError, entry.cause]) {
        if (nested) errors.add(nested)
      }
    }
  }
  return messages.join('\n')
}

function highNonceMessage(error) {
  const text = rpcMessages(error)
  const counts = /expected nonce to be\s+(0x[\da-f]+|\d+)\s+but got\s+(0x[\da-f]+|\d+)\b/i.exec(text)
  const hasCounts = counts && BigInt(counts[2]) > BigInt(counts[1])
  if (!hasCounts && !/\bnonce too high\b/i.test(text)) return null

  const detail = hasCounts ? ` Hardhat attendait ${BigInt(counts[1])} et MetaMask a envoyé ${BigInt(counts[2])}.` : ''
  return `Nonce trop élevé.${detail} Avant de réessayer, vérifiez le nonce « pending » du compte sur Hardhat Local. Utilisez cette valeur dans le champ « Nonce personnalisé » de MetaMask pour la nouvelle transaction.`
}

export function walletError(error) {
  const codes = [error?.code, error?.info?.error?.code, error?.data?.originalError?.code]
  const nonceMessage = highNonceMessage(error)
  let message
  if (codes.includes(4001) || codes.includes('ACTION_REJECTED')) message = 'Demande refusée dans MetaMask.'
  else if (nonceMessage) message = nonceMessage
  else if (codes.includes(-32002)) message = 'Une demande attend déjà votre réponse dans MetaMask.'
  else if (codes.includes(4100)) message = 'Autorisez AutoTrust à accéder au compte dans MetaMask.'
  else if (codes.includes(4900) || codes.includes(4901) || codes.includes('NETWORK_ERROR')) message = 'Connexion au réseau Ethereum interrompue.'
  else if (codes.includes('INSUFFICIENT_FUNDS')) message = 'Solde ETH insuffisant pour payer les frais de transaction.'
  else if (codes.includes('CALL_EXCEPTION')) {
    const reasons = {
      'Garage already authorized': 'Ce portefeuille est déjà autorisé. Utilisez le hash de sa transaction d’autorisation pour créer la fiche.',
      'Garage not authorized': 'Ce portefeuille n’est pas autorisé par le registre.',
      'Only admin can execute this function': 'Seul le portefeuille administrateur peut effectuer cette opération.',
      'Invalid garage address': 'L’adresse Ethereum du garage est invalide.',
      'Invalid vehicle ID': 'L’identifiant du véhicule est invalide.',
      'Vehicle already exists': 'Cet identifiant de véhicule existe déjà dans le registre.',
      'Vehicle does not exist': 'Ce véhicule est introuvable dans le registre.',
      'Invalid mileage': 'Le kilométrage doit être un entier positif.',
      'Mileage cannot decrease': 'Le kilométrage est inférieur au dernier relevé du véhicule.',
      'Invalid document hash': 'L’empreinte du justificatif est invalide.',
      'Review period active': 'Le délai de sept jours est encore en cours.',
      'Open maintenance': 'Une déclaration attend déjà une décision sur ce véhicule.',
      'Only proposed owner': 'Seul le portefeuille désigné peut accepter le rattachement.',
      'Review period ended': 'Le délai de décision est terminé. Faites constater l’expiration.',
      'Only vehicle owner': 'Seul le propriétaire accepté peut prendre cette décision.',
      'Owner approval required': 'Un accord valide du propriétaire est requis pour ces données.',
      'Invalid owner assignment': 'Ce véhicule a déjà un propriétaire ou l’adresse est invalide.',
      'Decision closed': 'Cette demande est déjà refusée ou utilisée.',
      'Invalid reviewing parties': 'Le garage doit être agréé et distinct du propriétaire.',
    }
    message = Object.hasOwn(reasons, error.reason) ? reasons[error.reason]
      : error.reason ? `Contrat : ${error.reason}` : 'Le contrat a refusé cette opération.'
  }
  else if (codes.includes('INVALID_ARGUMENT') || codes.includes('NUMERIC_FAULT')) message = 'Paramètre Ethereum invalide.'
  else if (codes.includes('TIMEOUT')) message = 'Le délai de réponse du nœud Ethereum est dépassé.'
  else if (codes.includes('BAD_DATA')) message = 'La réponse du contrat ne correspond pas à l’ABI de VehicleRegistry.'
  else if (codes.includes('SERVER_ERROR') || codes.includes('UNKNOWN_ERROR') || codes.includes(-32603)) {
    message = 'Le nœud Ethereum n’a pas pu traiter la demande.'
  }
  if (message) return new Error(message, { cause: error })
  return error instanceof Error ? error : new Error(error?.message || 'La demande Ethereum a échoué.')
}

async function walletRequest(method, params = [], wallet = requireWallet()) {
  try {
    return await wallet.request({ method, params })
  } catch (error) {
    throw walletError(error)
  }
}

export function sameWalletAddress(left, right) {
  return isHexString(left, 20) && isHexString(right, 20) && left.toLowerCase() === right.toLowerCase()
}

export async function getWalletAddress(wallet = requireWallet()) {
  const accounts = await walletRequest('eth_accounts', [], wallet)
  if (!accounts.length) return null
  // Certaines versions de MetaMask exposent aussi le compte sélectionné parmi les comptes connectés.
  const selected = wallet.selectedAddress
  const address = selected ? accounts.find(account => sameWalletAddress(account, selected)) : accounts[0]
  if (!isHexString(address, 20)) throw new Error('Connectez le compte sélectionné à AutoTrust dans MetaMask.')
  return getAddress(address.toLowerCase())
}

export async function getWalletChainId() {
  return Number(BigInt(await walletRequest('eth_chainId')))
}

export async function configureHardhatNetwork() {
  await walletRequest('wallet_addEthereumChain', [{
    chainId: chainHex, chainName: HARDHAT_CHAIN_ID === 31338 ? 'AutoTrust Local' : 'Hardhat Local', rpcUrls: [hardhatRpcUrl()],
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  }])
  if (await getWalletChainId() !== HARDHAT_CHAIN_ID) {
    await walletRequest('wallet_switchEthereumChain', [{ chainId: chainHex }])
  }
}

export async function ensureHardhatNetwork() {
  if (await getWalletChainId() === HARDHAT_CHAIN_ID) return
  const switchParams = [{ chainId: chainHex }]
  try {
    await requireWallet().request({ method: 'wallet_switchEthereumChain', params: switchParams })
  } catch (error) {
    if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw walletError(error)
    await configureHardhatNetwork()
  }
  if (await getWalletChainId() !== HARDHAT_CHAIN_ID) throw new Error(`Sélectionnez Hardhat Local (${HARDHAT_CHAIN_ID}) dans MetaMask.`)
}

export async function connectWallet() {
  if (!await getWalletAddress()) await walletRequest('eth_requestAccounts')
  try {
    await ensureHardhatNetwork()
  } catch (error) {
    throw new Error(`Hardhat Local (${HARDHAT_CHAIN_ID}) est requis. ${walletError(error).message}`, { cause: error })
  }
  const wallet = requireWallet()
  const address = await getWalletAddress(wallet)
  if (!address) throw new Error('Aucun compte MetaMask connecté.')
  const provider = new BrowserProvider(wallet, HARDHAT_CHAIN_ID, { cacheTimeout: -1 })
  try {
    const signer = await provider.getSigner(address)
    if (!sameWalletAddress(await signer.getAddress(), await getWalletAddress(wallet))) {
      throw new Error('Le compte MetaMask a changé. Recommencez la connexion.')
    }
    return { address, provider, signer }
  } catch (error) {
    throw walletError(error)
  }
}

export function subscribeWalletChanges({ onAccountsChanged, onChainChanged }) {
  const wallet = metaMask()
  if (!wallet) return () => {}
  const accounts = values => onAccountsChanged?.(values.filter(value => isHexString(value, 20)).map(value => getAddress(value.toLowerCase())))
  const chain = value => onChainChanged?.(Number(BigInt(value)))
  wallet.on('accountsChanged', accounts)
  wallet.on('chainChanged', chain)
  return () => {
    wallet.removeListener('accountsChanged', accounts)
    wallet.removeListener('chainChanged', chain)
  }
}
