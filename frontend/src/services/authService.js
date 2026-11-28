import api, { clearToken, getToken, saveToken } from './api.js'
import {
  connectWallet, getWalletAddress, getWalletChainId, HARDHAT_CHAIN_ID,
  isMetaMaskInstalled, sameWalletAddress, subscribeWalletChanges, walletError,
} from './walletService.js'

let revision = 0
let unsubscribe
let pendingLogin

function endSession(reason) {
  revision++
  pendingLogin = undefined
  unsubscribe?.()
  unsubscribe = undefined
  clearToken(reason)
}

export function logout() {
  endSession()
}

function watchSession() {
  if (!unsubscribe && isMetaMaskInstalled()) {
    // Un 401 peut déjà avoir effacé le JWT avant le prochain événement MetaMask.
    const changed = reason => endSession(pendingLogin || getToken() ? reason : undefined)
    unsubscribe = subscribeWalletChanges({
      onAccountsChanged: () => changed('accountChanged'),
      onChainChanged: () => changed('chainChanged'),
    })
  }
}

if (typeof window !== 'undefined' && getToken()) watchSession()

async function signIn(attempt) {
  const { address, signer } = await connectWallet()
  if (attempt !== revision) throw new Error('Connexion annulée.')
  watchSession()
  console.info('[auth/MetaMask]', { address, chainId: HARDHAT_CHAIN_ID })
  const { data: challenge } = await api.post('/auth/nonce', { address })
  if (!challenge?.message || typeof challenge.message !== 'string' ||
      !sameWalletAddress(challenge.address, address) || challenge.chainId !== HARDHAT_CHAIN_ID) {
    throw new Error('Le défi de connexion retourné par AutoTrust est invalide.')
  }
  if (attempt !== revision) throw new Error('Connexion annulée.')
  let signature
  try {
    signature = await signer.signMessage(challenge.message)
  } catch (error) {
    if (error.code === 'ACTION_REJECTED' || error.code === 4001 || error.info?.error?.code === 4001) {
      throw new Error('Signature refusée dans MetaMask. Vous pouvez réessayer.', { cause: error })
    }
    throw walletError(error)
  }
  if (attempt !== revision) throw new Error('Connexion annulée.')
  const { data } = await api.post('/auth/verify', { address, signature })
  if (typeof data?.token !== 'string' || !data.token) throw new Error('Le serveur n’a pas renvoyé de JWT.')
  const [currentAddress, chainId] = await Promise.all([getWalletAddress(), getWalletChainId()])
  if (attempt !== revision || !sameWalletAddress(currentAddress, address) || chainId !== HARDHAT_CHAIN_ID) {
    throw new Error('Connexion annulée. Vérifiez le compte et le réseau sélectionnés.')
  }
  saveToken(data.token)
  watchSession()
  return { address }
}

export function login() {
  if (pendingLogin) return pendingLogin
  logout()
  const attempt = revision
  pendingLogin = signIn(attempt).finally(() => {
    if (attempt === revision) pendingLogin = undefined
  })
  return pendingLogin
}

export async function getCurrentUser() {
  const token = getToken()
  const { data } = await api.get('/auth/me')
  if (getToken() !== token) throw new Error('La session a changé pendant la requête.')
  watchSession()
  return data
}
