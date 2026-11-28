import { Link, useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'

export default function AccessDeniedPage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  function changeWallet() {
    signOut()
    navigate('/login', { replace: true })
  }
  return <main className="at-entry">
    <h1>Accès refusé</h1>
    <p>Ce portefeuille ne dispose pas du rôle requis pour accéder à cet espace.</p>
    <Link to="/search"><ArrowLeft size={17} aria-hidden="true" />Rechercher un véhicule</Link>
    {user && <p><button type="button" onClick={changeWallet}>Changer de portefeuille</button></p>}
  </main>
}
