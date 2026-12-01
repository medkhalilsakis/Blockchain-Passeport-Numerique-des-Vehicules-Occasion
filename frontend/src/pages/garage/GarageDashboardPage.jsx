import { statusLabels as decisions } from '../../utils/maintenanceStatus.js'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  ArrowUpRight, CarFront, CircleAlert, ClipboardList, Gauge, Plus, RefreshCw, ShieldCheck, Wallet, Wrench,
} from 'lucide-react'
import { eventId, maintenanceDate } from '../../services/garageMaintenance.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'

const statusLabels = {
  checking: 'Vérification de l’autorisation…', authorized: 'Garage autorisé',
  disabled: 'Garage désactivé', denied: 'Accès refusé', unknown: 'Autorisation indisponible',
}

export function GarageFeedback({ authorization, error }) {
  let message = error
  if (authorization === 'disabled') message = 'Votre garage est désactivé dans VehicleRegistry. Contactez l’administrateur pour rétablir votre autorisation.'
  if (!message) return null
  return <div className="gd-warning" role="alert"><CircleAlert size={19} aria-hidden="true" /><span>{message}</span></div>
}

export function GarageRefresh({ busy, refresh }) {
  return <button className="gd-button" type="button" onClick={refresh} disabled={busy}>
    <RefreshCw size={16} aria-hidden="true" className={busy ? 'gd-spin' : ''} />{busy ? 'Chargement…' : 'Actualiser'}
  </button>
}

function Metric({ icon: Icon, label, value, tone }) {
  return <div className={'gd-metric ' + tone}>
    <dt><Icon size={20} aria-hidden="true" />{label}</dt><dd>{value}</dd>
  </div>
}

function RecentHistory({ records, busy }) {
  const navigate = useNavigate()
  const [limit, setLimit] = useState(6)
  if (!records || !records.length) return <div className="gd-empty" role="status"><ClipboardList size={28} aria-hidden="true" />
    {busy ? 'Chargement des interventions…' : records ? 'Aucune intervention indexée pour ce garage.' : 'Historique indisponible.'}
  </div>
  return <>
    <table className="gd-table" aria-label="Interventions récentes du garage">
      <thead><tr><th>Identifiant véhicule</th><th>Kilométrage</th><th>Entretien</th><th>Décision</th><th>Date</th><th>Transaction</th><th>Action</th></tr></thead>
      <tbody>{records.slice(0, limit).map(row => {
        const vehiclePath = '/garage/vehicules/' + (row.public_id ?? row.vehicleId)
        const historyPath = vehiclePath + '#' + eventId(row)
        return <tr key={eventId(row)} onClick={event => {
          if (!event.target.closest('a') && !window.getSelection()?.toString()) navigate(historyPath)
        }}>
          <td data-label="Véhicule"><Link className="gd-ref-link" to={historyPath} title={row.public_id ?? 'Véhicule historique'}
            aria-label={`Ouvrir l’historique de l’intervention du véhicule`}>
            {row.public_id?.slice(0, 8) ?? 'Véhicule historique'}</Link></td>
          <td data-label="Kilométrage">{row.mileage.toLocaleString('fr-FR')} km</td>
          <td data-label="Entretien">{maintenanceTypes[row.maintenanceType] ?? `Type ${row.maintenanceType}`}</td>
          <td data-label="Décision">{decisions[row.status]}</td><td data-label="Date"><time dateTime={new Date(row.blockTimestamp * 1000).toISOString()}>{maintenanceDate.format(row.blockTimestamp * 1000)}</time></td>
          <td data-label="Transaction"><code title={row.transactionHash}>{row.transactionHash.slice(0, 8)}…{row.transactionHash.slice(-6)}</code></td>
          <td data-label="Action"><Link className="gd-vehicle-link" to={vehiclePath}>Consulter le véhicule <ArrowUpRight size={14} aria-hidden="true" /></Link></td>
        </tr>
      })}</tbody>
    </table>
    {limit < records.length && <div className="gd-more"><button type="button" className="gd-button" onClick={() => setLimit(value => value + 6)}>Afficher les interventions suivantes</button></div>}
  </>
}

export function GarageMaintenanceHistoryPage({ records, busy, authorization, error, refresh }) {
  return <section className="gd-panel"><header className="gd-panel-head"><h1>Historique des interventions</h1>
    <GarageRefresh busy={busy} refresh={refresh} /></header>
    <GarageFeedback authorization={authorization} error={error} /><RecentHistory records={records} busy={busy} /></section>
}

export default function GarageDashboardPage({ address, authorization, records, busy, error, refresh }) {
  const latest = records?.[0]
  return <>
    <header className="gd-hero">
      <span className={'gd-badge ' + authorization}><ShieldCheck size={15} aria-hidden="true" />{statusLabels[authorization]}</span>
      <h1>Bienvenue dans votre espace garage.</h1>
      <div className="gd-wallet"><Wallet size={17} aria-hidden="true" /><code aria-label={'Adresse Ethereum connectée ' + address}>{address}</code></div>
      {authorization === 'authorized'
        ? <Link className="gd-button gd-primary" to="/garage/maintenance/new"><Plus size={18} aria-hidden="true" />Ajouter une intervention</Link>
        : <button type="button" className="gd-button gd-primary" disabled><Plus size={18} aria-hidden="true" />Ajouter une intervention</button>}
    </header>
    <GarageFeedback authorization={authorization} error={error} />
    <section aria-labelledby="gd-activity">
      <div className="gd-section-title"><h2 id="gd-activity">Activité du garage</h2><GarageRefresh busy={busy} refresh={refresh} /></div>
      <dl className="gd-metrics" aria-busy={busy}>
        <Metric icon={Wrench} label="Interventions enregistrées" tone="mint" value={records ? records.length.toLocaleString('fr-FR') : '—'} />
        <Metric icon={CarFront} label="Véhicules traités" tone="blue" value={records ? new Set(records.map(row => row.vehicleId)).size.toLocaleString('fr-FR') : '—'} />
        <Metric icon={Gauge} label="Dernier kilométrage déclaré" tone="ochre" value={latest ? <>{latest.mileage.toLocaleString('fr-FR')} <small>km</small></> : '—'} />
        {['PENDING','APPROVED','REJECTED','EXPIRED'].map(status=><Metric key={status} icon={ClipboardList} label={decisions[status]} tone="blue" value={records ? records.filter(r=>r.status===status).length : '—'} />)}
      </dl>
    </section>
    <section className="gd-panel" aria-labelledby="gd-history">
      <header className="gd-panel-head"><h2 id="gd-history">Historique récent</h2>
        <p>Interventions de votre portefeuille indexées depuis la blockchain.</p></header>
      <RecentHistory records={records} busy={busy} />
    </section>
  </>
}
