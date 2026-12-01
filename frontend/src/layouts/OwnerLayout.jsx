import { Link, NavLink, Outlet } from 'react-router'
import { CarFront, LogOut, ShieldCheck, UserRound, Wallet } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import '../pages/owner/OwnerWorkspace.css'

export default function OwnerLayout() {
  const { user, signOut } = useAuth()
  return (
    <div className="owner-workspace">
      <a className="owner-skip" href="#owner-content">Aller au contenu</a>
      <aside className="owner-sidebar">
        <Link className="owner-brand" to="/" aria-label="AutoTrust — Accueil">
          <span><ShieldCheck size={22} aria-hidden="true" /></span> AutoTrust
        </Link>
        <nav aria-label="Espace propriétaire">
          <NavLink to="/owner" end><CarFront size={18} aria-hidden="true" /> Mes véhicules</NavLink>
          <NavLink to="/owner/profile"><UserRound size={18} aria-hidden="true" /> Mes coordonnées</NavLink>
          {user.roles.includes('ADMIN') && <Link to="/admin">Administration</Link>}
          {user.roles.includes('GARAGE') && <Link to="/garage">Espace garage</Link>}
        </nav>
        <div className="owner-session">
          <p><Wallet size={16} aria-hidden="true" /> <code title={user.address}>{user.address.slice(0, 8)}…{user.address.slice(-4)}</code></p>
          <button type="button" onClick={signOut}><LogOut size={17} aria-hidden="true" /> Déconnexion</button>
        </div>
      </aside>
      <main id="owner-content" className="owner-main"><Outlet /></main>
    </div>
  )
}
