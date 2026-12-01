import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { LayoutDashboard, Search, LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { isAuthorizedGarage } from '../services/contractService.js'
import { getGarageHistory } from '../services/garageMaintenance.js'
import '../pages/garage/GarageDashboardPage.css'

const loading = { authorization: 'checking', records: null, error: '', busy: true }

export default function GarageLayout() {
  const { user, signOut } = useAuth()
  const address = user.address
  const [data, setData] = useState(loading)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => { setData(loading); setRevision(value => value + 1) }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    function update(authorization, records, error = '') {
      if (!signal.aborted) setData({ authorization, records, error, busy: false })
    }
    async function load() {
      let authorization = 'unknown'
      try {
        const authorized = await isAuthorizedGarage(address)
        if (signal.aborted) return
        if (!authorized) { update('disabled', null); return }
        authorization = 'authorized'
        const records = await getGarageHistory(address, signal)
        update(authorization, records)
      } catch (error) {
        if (signal.aborted) return
        if (error.response?.status === 403) {
          const stillAuthorized = await isAuthorizedGarage(address).catch(() => null)
          if (stillAuthorized === false) { update('disabled', null); return }
          update('denied', null, 'L’API a refusé l’accès à l’historique du garage. ' + error.message)
        } else update(authorization, null, error.message)
      }
    }
    void load()
    return () => controller.abort()
  }, [address, revision])

  useEffect(() => {
    function onVisible() { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const workspace = { ...data, address, refresh }
  return <div className="gd-layout">
    <a className="gd-skip" href="#garage-content">Aller au contenu</a>
    <header className="gd-top"><div className="gd-wrap gd-top-inner">
      <Link className="gd-brand" to="/" aria-label="AutoTrust — Accueil"><span><ShieldCheck aria-hidden="true" /></span>Auto<b>Trust</b></Link>
      <nav aria-label="Navigation du garage"><NavLink to="/garage" end><LayoutDashboard size={16} aria-hidden="true" />Tableau de bord</NavLink><NavLink to="/garage/vehicules/recherche"><Search size={16} aria-hidden="true"/>Rechercher un véhicule</NavLink><NavLink to="/garage/maintenance" end>Historique</NavLink>
        {user.roles.includes('OWNER') && <NavLink to="/owner">Espace propriétaire</NavLink>}
      </nav>
      <button type="button" className="gd-logout" onClick={signOut}><LogOut size={17} aria-hidden="true" />Déconnexion</button>
    </div></header>
    <main id="garage-content" className="gd-wrap gd-main">
      <Outlet context={workspace} />
    </main>
  </div>
}
