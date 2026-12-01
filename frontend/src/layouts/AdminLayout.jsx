import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { CarFront, FilePlus2, LayoutDashboard, LogOut, Menu, PanelsTopLeft, ShieldCheck, Warehouse, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import '../pages/admin/AdminDashboardPage.css'

const navigation = [
  { to: '/admin', icon: LayoutDashboard, label: 'Tableau de bord', end: true },
  { to: '/admin/garages', icon: Warehouse, label: 'Gestion des garages' },
  { to: '/admin/vehicles', icon: CarFront, label: 'Gestion des véhicules', end: true },
  { to: '/admin/vehicles/new', icon: FilePlus2, label: 'Enregistrement des véhicules' },
]

export default function AdminLayout() {
  const { user, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  return (
    <div className="at-admin">
      <a className="ad-skip" href="#admin-content">Aller au contenu</a>
      <aside className="ad-sidebar">
        <div className="ad-brand-row">
          <Link to="/" className="ad-brand"><span><ShieldCheck aria-hidden="true" /></span>Auto<b>Trust</b></Link>
          <button className="ad-menu" type="button" aria-controls="admin-navigation" aria-expanded={open}
            aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
        <div className={'ad-sidebar-body' + (open ? ' ad-open' : '')} id="admin-navigation">
          <nav aria-label="Navigation administrateur">
            {navigation.map(({ to, icon: Icon, label, end }) => (
              <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}>
                <Icon size={19} aria-hidden="true" />{label}
              </NavLink>
            ))}
            {user.roles.includes('OWNER') && <NavLink to="/owner" onClick={() => setOpen(false)}>
              <CarFront size={19} aria-hidden="true" />Espace propriétaire
            </NavLink>}
          </nav>
          <button className="ad-logout" type="button" onClick={signOut}><LogOut size={18} />Déconnexion</button>
        </div>
      </aside>
      <main id="admin-content" className="ad-main">
        <div className="ad-workspace"><PanelsTopLeft size={16} aria-hidden="true" /> Espace administrateur</div>
        <Outlet />
      </main>
    </div>
  )
}
