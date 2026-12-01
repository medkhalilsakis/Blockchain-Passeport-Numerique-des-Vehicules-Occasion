import { useState } from 'react'
import { Link, Navigate } from 'react-router'
import {
  ArrowLeft, ArrowRight, CircleAlert, Hexagon, LoaderCircle, ShieldCheck, Wallet,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import { HARDHAT_CHAIN_ID } from '../../services/walletService.js'
import './LoginPage.css'

const destinations = { ADMIN: '/admin', GARAGE: '/garage', OWNER: '/owner', USER: '/search' }

export default function LoginPage() {
  const { user, busy, error, signIn, signOut } = useAuth()
  const [requestedLogin, setRequestedLogin] = useState(false)
  function connect() {
    setRequestedLogin(true)
    void signIn()
  }
  if (user && requestedLogin) return <Navigate to={destinations[user.role]} replace />

  return (
    <div className="wallet-login">
      <header className="wallet-login-header">
        <Link className="wallet-login-brand" to="/" aria-label="AutoTrust — Accueil">
          <span className="wallet-login-shield"><ShieldCheck aria-hidden="true" /></span>
          <span>Auto<span>Trust</span></span>
        </Link>
        <Link className="wallet-login-back" to="/"><ArrowLeft size={16} aria-hidden="true" /> Retour à l’accueil</Link>
      </header>

      <main className="wallet-login-main">
        <section className="wallet-login-card" aria-labelledby="login-title">
          <div className="wallet-login-illustration" aria-hidden="true">
            <div className="wallet-login-orbit"><span><Wallet size={38} strokeWidth={1.5} /></span></div>
          </div>
          <h1 id="login-title">Connexion <em>sécurisée</em></h1>
          <p className="wallet-login-intro">
            {user ? <>Portefeuille connecté <code>{user.address}</code> · {user.role}</>
              : 'Connectez votre portefeuille Ethereum et signez le message dans MetaMask pour accéder à votre espace AutoTrust.'}
          </p>
          <dl className="wallet-login-network">
            <dt><Hexagon size={16} aria-hidden="true" /> Réseau requis</dt>
            <dd>Hardhat Local <span>· {HARDHAT_CHAIN_ID}</span></dd>
          </dl>
          {user ? <>
            <Link className="wallet-login-connect" to={destinations[user.role]}>Accéder à mon espace</Link>
            {user.ownsVehicle && user.role !== 'OWNER' && <Link to="/owner">Mes véhicules</Link>}
            {user.authorizedGarage && user.role !== 'GARAGE' && <Link to="/garage">Mon garage</Link>}
            <button className="wallet-login-signout" type="button" onClick={signOut}>Se déconnecter</button>
          </> : <button className="wallet-login-connect" type="button" onClick={connect} disabled={busy}>
            {busy ? <LoaderCircle className="wallet-login-spinner" size={19} aria-hidden="true" /> : <Wallet size={19} aria-hidden="true" />}
            <span aria-live="polite">{busy ? 'Connexion en cours…' : 'Connecter MetaMask'}</span>
            {!busy && <ArrowRight className="wallet-login-arrow" size={18} aria-hidden="true" />}
          </button>}
          {error && <div className="wallet-login-error" role="alert"><CircleAlert size={18} aria-hidden="true" /><p>{error}</p></div>}
          <p className="wallet-login-note"><ShieldCheck size={15} aria-hidden="true" /> La signature de connexion est gratuite.</p>
        </section>
      </main>

      <footer className="wallet-login-footer"><small>© {new Date().getFullYear()} AutoTrust</small></footer>
    </div>
  )
}
