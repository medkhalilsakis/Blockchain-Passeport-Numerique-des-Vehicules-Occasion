import { useEffect, useState } from 'react'
import { CarFront, ShieldCheck, Wrench, RefreshCw, ArrowUpRight, Wallet, LogOut } from 'lucide-react'
import { Link, NavLink, useParams } from 'react-router'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'
import {
  changeVehiclePermission, getOwnedVehicles, getPassportHistory, getVehicleOwner,
  hasVehiclePermission, listApprovedGarages, listGarageVehicles,
} from '../../services/contractService.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'
import './PermissionsPage.css'

async function vehicleCard(id, signal) {
  try {
    const { data } = await api.get('/vehicles/' + id, { signal })
    return { id, label: [data.brand, data.model, data.year].filter(Boolean).join(' '), publicId: data.public_id }
  } catch {
    return { id, label: 'Passeport véhicule' }
  }
}

async function load(view, address, id, signal) {
  if (view === 'detail') {
    if ((await getVehicleOwner(id)).toLowerCase() !== address.toLowerCase()) throw new Error('Ce véhicule appartient à un autre portefeuille.')
    const [vehicle, history, garages] = await Promise.all([
      vehicleCard(id, signal), getPassportHistory(id, signal), listApprovedGarages(),
    ])
    const permissions = await Promise.all(garages.map(async garage => ({ garage, active: await hasVehiclePermission(id, garage) })))
    return { vehicle, history, permissions }
  }
  const ids = view === 'garage' ? await listGarageVehicles(address) : await getOwnedVehicles(address)
  if (view === 'dashboard') return { count: ids.length, preview: await Promise.all(ids.slice(0, 3).map(id => vehicleCard(id, signal))), garages: await listApprovedGarages() }
  return { vehicles: await Promise.all(ids.map(id => vehicleCard(id, signal))) }
}

function Workspace({ view, id, user, signOut }) {
  const [revision, refresh] = useState(0)
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    load(view, user.address, id, controller.signal).then(result => {
      if (!controller.signal.aborted) { setData(result); setLoadError('') }
    }).catch(error => {
      if (!controller.signal.aborted) { setData(null); setLoadError(error.message) }
    })
    return () => controller.abort()
  }, [view, user.address, id, revision])

  async function change({ garage, active }) {
    setPending(true)
    setNotice('Confirmez la transaction dans MetaMask.')
    try {
      await changeVehiclePermission(!active, id, garage, user.address, {
        onSubmitted: tx => setNotice('Transaction en attente de confirmation · ' + tx.hash),
      })
      setNotice(active ? 'Révocation confirmée.' : 'Autorisation confirmée.')
    } catch (error) { setNotice(error.message) }
    finally { setPending(false); refresh(n => n + 1) }
  }

  const titles = { dashboard: 'Tableau de bord propriétaire', vehicles: 'Mes véhicules', detail: 'Passeport du véhicule', garage: 'Véhicules autorisés' }
  return <section className="permission-space">
    {view !== 'garage' && <nav aria-label="Espace propriétaire">
      <Link className="op-brand" to="/"><ShieldCheck />AutoTrust</Link>
      <NavLink end to="/owner">Tableau de bord</NavLink><NavLink to="/owner/vehicles">Mes véhicules</NavLink>
      <button onClick={signOut}><LogOut size={16} />Déconnexion</button>
    </nav>}
    <header className={'op-head ' + (view === 'dashboard' ? 'op-cover' : '')}>
      <h1>{titles[view]}</h1>
      <p><Wallet size={16} aria-hidden="true" /> Portefeuille connecté <code>{user.address}</code></p>
      <button disabled={pending} onClick={() => refresh(n => n + 1)}><RefreshCw size={15} />Actualiser</button>
    </header>
    {view === 'dashboard' && <section className="op-profile" aria-labelledby="op-profile-title">
      <h2 id="op-profile-title">Mes informations personnelles</h2>
      {user.ownerProfile ? <dl>
        <div><dt>Prénom</dt><dd>{user.ownerProfile.firstName}</dd></div>
        <div><dt>Nom</dt><dd>{user.ownerProfile.lastName}</dd></div>
      </dl> : <p>Votre nom et votre prénom n’ont pas encore été renseignés par l’administrateur.</p>}
    </section>}
    {loadError && <p role="alert">{loadError}</p>}
    {!data && !loadError && <p role="status">Lecture du registre…</p>}
    {notice && <p role="status">{notice}</p>}
    {data && view === 'dashboard' && <div className="op-grid">
      <article><CarFront className="op-icon" /><h2><Link to="/owner/vehicles">Mes véhicules ({data.count})</Link></h2>
      {data.preview.length ? <ul>{data.preview.map(v => <li key={v.id}><Link className="op-vehicle" to={'/owner/vehicles/' + v.id}>{v.label}<ArrowUpRight size={18} /></Link></li>)}</ul> : <p>Aucun véhicule enregistré.</p>}
      </article><article><Wrench className="op-icon" /><h2>Garages agréés ({data.garages.length})</h2>
      {data.garages.length ? <ul>{data.garages.map(g => <li key={g}><code>{g}</code></li>)}</ul> : <p>Aucun garage agréé.</p>}
      </article></div>}
    {data?.vehicles && (data.vehicles.length ? <ul>{data.vehicles.map(v => <li key={v.id}>
      <strong>{v.label}</strong><code>{v.id}</code>
      {view === 'garage' ? <Link to={'/garage/maintenance/new?vehicle=' + v.id}>Ajouter une intervention</Link>
        : <Link to={'/owner/vehicles/' + v.id}>Historique et autorisations</Link>}
    </li>)}</ul> : <p>Aucun véhicule associé à ce portefeuille.</p>)}
    {data?.vehicle && <>
      <h2>{data.vehicle.label}</h2><code>{id}</code>
      <p>Dernier relevé · {data.history.lastMileage.toLocaleString('fr-FR')} km</p>
      <h2>Historique ({data.history.records.length})</h2>
      {data.history.records.length ? <ol>{data.history.records.map((r, i) => <li key={i}>
        <strong>{maintenanceTypes[Number(r.maintenanceType)]} · {r.mileage.toLocaleString('fr-FR')} km</strong>
        <span>{new Date(Number(r.timestamp) * 1000).toLocaleDateString('fr-FR')}</span>
        <code>Garage · {r.garage}</code><code>Empreinte · {r.detailsHash}</code>
      </li>)}</ol> : <p>Aucune intervention enregistrée.</p>}
      <h2>Autorisations des garages</h2>
      {data.permissions.length ? <ul>{data.permissions.map(p => <li key={p.garage}>
        <code>{p.garage}</code><span>{p.active ? 'Autorisé sur ce véhicule' : 'Sans autorisation sur ce véhicule'}</span>
        <button disabled={pending} onClick={() => change(p)}>{p.active ? 'Révoquer' : 'Autoriser'}</button>
      </li>)}</ul> : <p>Aucun garage agréé à autoriser.</p>}
    </>}
  </section>
}

export default function PermissionsPage({ view }) {
  const { user, signOut } = useAuth()
  const { vehicleId } = useParams()
  return <Workspace key={[view, vehicleId, user.address].join('/')} view={view} id={vehicleId} user={user} signOut={signOut} />
}
