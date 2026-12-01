import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { getToken, onTokenCleared } from '../services/api.js'
import { getCurrentUser, login, logout } from '../services/authService.js'
import {
  getWalletAddress, getWalletChainId, HARDHAT_CHAIN_ID, isMetaMaskInstalled, sameWalletAddress,
} from '../services/walletService.js'

const AuthContext = createContext(null)
const roles = ['ADMIN', 'GARAGE', 'OWNER']

async function readProfile(signedAddress) {
  const token = getToken()
  const user = await getCurrentUser()
  const [address, chainId] = await Promise.all([getWalletAddress(), getWalletChainId()])
  if (!token || token !== getToken()) throw new Error('La session a changé. Reconnectez votre portefeuille.')
  if (chainId !== HARDHAT_CHAIN_ID || user?.chainId !== HARDHAT_CHAIN_ID) {
    throw new Error(`Sélectionnez le réseau Hardhat Local (${HARDHAT_CHAIN_ID}) dans MetaMask.`)
  }
  if (!sameWalletAddress(user?.address, address) || (signedAddress && !sameWalletAddress(signedAddress, address))) {
    throw new Error('Le compte MetaMask a changé. Reconnectez votre portefeuille.')
  }
  const role = typeof user.role === 'string' ? user.role.trim().toUpperCase() : ''
  if (!roles.includes(role)) throw new Error('Le rôle renvoyé par AutoTrust est inconnu.')
  console.info('[auth/profil]', { metaMask: address, apiAddress: user.address, apiRole: user.role, frontendRole: role, chainId })
  return { address, role, chainId, roles: (user.roles ?? [role]).filter(r => roles.includes(r)) }
}

function errorMessage(error) {
  if (error.isAxiosError && !error.response) {
    return 'Le serveur AutoTrust est injoignable. Vérifiez votre connexion puis réessayez.'
  }
  return error.message || 'La connexion a échoué. Veuillez réessayer.'
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [busy, setBusy] = useState(() => Boolean(getToken()))
  const [error, setError] = useState('')
  const signingIn = useRef(null)
  const navigate = useNavigate()
  const reconnect = useEffectEvent(reason => {
    signingIn.current = null
    setBusy(false)
    setError(reason === 'chainChanged' ? 'Le réseau MetaMask a changé. Reconnectez votre portefeuille.'
      : 'Le compte MetaMask a changé. Authentifiez le portefeuille sélectionné.')
    navigate('/login', { replace: true })
  })

  useEffect(() => {
    let active = true
    const unsubscribe = onTokenCleared(event => {
      setUser(null)
      if (event.detail === 'accountChanged' || event.detail === 'chainChanged') reconnect(event.detail)
    })
    const restoringToken = getToken()
    if (restoringToken) {
      readProfile().then(profile => {
        if (active && getToken() === restoringToken) setUser(profile)
      }).catch(cause => {
        if (active && getToken() === restoringToken) {
          logout()
          setError(errorMessage(cause))
        }
      }).finally(() => { if (active && !signingIn.current) setBusy(false) })
    }
    return () => {
      active = false
      unsubscribe()
      if (signingIn.current) {
        signingIn.current = null
        logout()
      }
    }
  }, [])

  async function signIn() {
    if (busy || signingIn.current) return
    const attempt = Symbol()
    signingIn.current = attempt
    setBusy(true)
    setError('')
    try {
      if (!isMetaMaskInstalled()) throw new Error('MetaMask est introuvable. Installez ou activez l’extension dans votre navigateur.')
      const { address } = await login()
      const token = getToken()
      const profile = await readProfile(address)
      if (signingIn.current === attempt && token === getToken()) {
        setUser(profile)
      }
    } catch (cause) {
      if (signingIn.current === attempt) {
        logout()
        setError(errorMessage(cause))
      }
    } finally {
      if (signingIn.current === attempt) {
        signingIn.current = null
        setBusy(false)
      }
    }
  }

  return (
    <AuthContext.Provider value={{ user, busy, error, signIn, refreshProfile: async () => setUser(await readProfile(user.address)), signOut: logout }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components -- Hook public du fournisseur de session.
export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider est requis pour accéder à la session AutoTrust.')
  return value
}
