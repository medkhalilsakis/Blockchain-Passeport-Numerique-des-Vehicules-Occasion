import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  Activity, ArrowUpRight, BadgeCheck, CarFront, CircleAlert, ClipboardList, Database,
  FilePlus2, List, Plus, RefreshCw, Store, Wallet,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'
import { countAuthorizedGarages, getRegistryHead } from '../../services/contractService.js'
import GarageManagementPage from './GarageManagementPage.jsx'
import VehicleManagementPage from './VehicleManagementPage.jsx'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'

const initial = { overview: null, head: null, authorized: null, apiError: '', rpcError: '', countError: '' }
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const actions = [
  { to: '/admin/garages/nouveau', label: 'Ajouter un garage', icon: Plus },
  { to: '/admin/vehicles/new', label: 'Enregistrer un véhicule', icon: FilePlus2 },
  { to: '/admin/vehicles', label: 'Consulter les véhicules', icon: CarFront },
  { to: '/admin/garages', label: 'Consulter les garages', icon: List },
]

function Metric({ icon: Icon, label, value, source, tone }) {
  return <div className={'ad-metric ad-' + tone}>
    <dt><span className="ad-icon"><Icon size={21} aria-hidden="true" /></span>{label}</dt>
    <dd>{value}</dd><dd className="ad-source">{source}</dd>
  </div>
}

function ShortHash({ value }) {
  return <span className="ad-hash" title={value} aria-label={value}>{value.slice(0, 8)}…{value.slice(-6)}</span>
}

function Maintenance({ records, error }) {
  if (error) return <p className="ad-empty">Les interventions sont indisponibles. Réessayez avec « Actualiser ».</p>
  if (!records) return <p className="ad-empty" role="status">Chargement des interventions…</p>
  if (!records.length) return <div className="ad-empty">
    <ClipboardList size={28} aria-hidden="true" /><p>Aucune intervention indexée pour le moment.</p>
  </div>
  return <div className="ad-table-scroll" tabIndex={0} role="region" aria-label="Dernières interventions">
    <table><thead><tr><th>Véhicule</th><th>Intervention</th><th>Garage</th><th>Kilométrage</th><th>Date</th></tr></thead>
      <tbody>{records.map(row => <tr key={row.transactionHash + ':' + row.logIndex}>
        <td>{row.brand && <strong>{row.brand} {row.model}</strong>}{row.public_id && <Link to={'/vehicle/' + row.public_id}>Passeport</Link>}</td>
        <td>{maintenanceTypes[row.maintenanceType] ?? `Type ${row.maintenanceType}`}</td>
        <td>{row.garageName ?? <ShortHash value={row.garageWallet} />}</td>
        <td>{BigInt(row.mileage).toLocaleString('fr-FR')} km</td>
        <td>{date.format(row.blockTimestamp * 1000)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

export default function AdminDashboardPage() {
  const { user } = useAuth()
  const [data, setData] = useState(initial)
  const [revision, setRevision] = useState(0)
  const { overview, head, authorized, apiError, rpcError, countError } = data

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    function update(fields) {
      if (!signal.aborted) setData(previous => ({ ...previous, ...fields }))
    }
    api.get('/admin/dashboard', { signal })
      .then(({ data }) => {
        if (!Number.isSafeInteger(data?.registeredGarages) || !Number.isSafeInteger(data?.vehicles) ||
            !Array.isArray(data?.recentMaintenance)) {
          throw new Error('La réponse de l’API ne contient pas le bilan attendu.')
        }
        update({ overview: data })
      })
      .catch(error => update({ apiError: error.message }))
    getRegistryHead().then(async head => {
      if (signal.aborted) return
      update({ head })
      try {
        update({ authorized: await countAuthorizedGarages(head.blockNumber, signal) })
      } catch (error) {
        update({ countError: error.message })
      }
    }).catch(error => update({ rpcError: error.message }))
    return () => controller.abort()
  }, [revision])

  const busy = (!overview && !apiError) || (authorized === null && !rpcError && !countError)
  const network = head ? 'Connecté' : rpcError ? 'Indisponible' : 'Vérification…'
  function refresh() { setData(initial); setRevision(value => value + 1) }

  return <>
    <header className="ad-hero">
      <div className={'ad-network' + (head ? ' online' : '')}><span />{head ? 'Hardhat Local · Connecté' : 'Réseau · ' + network}</div>
      <h1>Tableau de bord</h1>
      <div className="ad-wallet"><Wallet size={16} aria-hidden="true" /><span>Administrateur</span><code>{user.address}</code></div>
    </header>
    <section aria-labelledby="ad-overview">
      <div className="ad-section-title"><h2 id="ad-overview">Vue d’ensemble</h2>
        <button className="ad-btn" type="button" disabled={busy} onClick={refresh}>
          <RefreshCw size={15} aria-hidden="true" className={busy ? 'ad-spin' : ''} />{busy ? 'Chargement…' : 'Actualiser'}
        </button>
      </div>
      {(apiError || rpcError || countError) && <div role="alert" className="ad-error">
        <CircleAlert size={18} /><div>
          {apiError && <p>Données SQLite indisponibles. {apiError}</p>}
          {rpcError && <p>Registre Ethereum inaccessible. {rpcError}</p>}
          {countError && <p>Lecture des autorisations impossible. {countError}</p>}
        </div>
      </div>}
      <dl className="ad-metrics" aria-busy={Boolean(busy)}>
        <Metric icon={Store} label="Garages enregistrés" value={overview?.registeredGarages.toLocaleString('fr-FR') ?? '—'} source="Fiches dans SQLite" tone="sage" />
        <Metric icon={BadgeCheck} label="Garages autorisés" value={authorized?.toLocaleString('fr-FR') ?? '—'} source="Autorisations du contrat" tone="blue" />
        <Metric icon={CarFront} label="Véhicules enregistrés" value={overview?.vehicles.toLocaleString('fr-FR') ?? '—'} source="Fiches dans SQLite" tone="sand" />
        <Metric icon={Activity} label="Connexion Ethereum" value={network} source={head ? `Bloc ${head.blockNumber.toLocaleString('fr-FR')} · Chaîne ${head.chainId}` : 'Registre VehicleRegistry'} tone="teal" />
      </dl>
    </section>
    <section aria-labelledby="ad-actions"><div className="ad-section-title"><h2 id="ad-actions">Actions rapides</h2></div>
      <div className="ad-actions">{actions.map(({ to, icon: Icon, label }) => <Link key={to} to={to}>
        <span className="ad-action-icon"><Icon size={19} aria-hidden="true" /></span>{label}<ArrowUpRight size={16} aria-hidden="true" />
      </Link>)}</div>
    </section>
    <GarageManagementPage key={'garages-'+revision} embedded />
    <VehicleManagementPage key={'vehicles-'+revision} embedded />
    <section className="ad-panel" aria-labelledby="ad-ledger"><div className="ad-panel-head"><h2 id="ad-ledger">Transactions indexées</h2></div>
      {overview?.transactions?.length ? <div className="ad-table-scroll"><table><thead><tr><th>Bloc</th><th>Événement</th><th>Transaction</th></tr></thead><tbody>
        {overview.transactions.map(event=><tr key={event.tx+':'+event.logIndex}><td>{event.blockNumber}</td><td>{event.action}</td><td><code>{event.tx}</code></td></tr>)}
      </tbody></table></div> : <p className="ad-empty">{apiError || (overview?'Aucune transaction indexée.':'Chargement…')}</p>}</section>
    <section className="ad-panel" aria-labelledby="ad-maintenance">
      <div className="ad-panel-head"><div><h2 id="ad-maintenance">Dernières interventions</h2>
        <p>Copie des événements blockchain indexés dans SQLite.</p></div><Database size={20} aria-hidden="true" /></div>
      <section><h2>Contestations des propriétaires</h2>{overview?.disputes?.length ?
        overview.disputes.map(d=><article key={d.transactionHash}><code>{d.vehicleId}</code><p>{d.reason || 'Motif indisponible dans AutoTrust.'}</p><code>{d.reasonHash}</code></article>):
        <p>{apiError || (overview?'Aucune contestation indexée.':'Chargement…')}</p>}</section>
      <Maintenance records={overview?.recentMaintenance} error={apiError} />
    </section>
  </>
}
