import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import api from '../../services/api.js'
import { eventId, maintenanceDate } from '../../services/garageMaintenance.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'
import { GarageFeedback, GarageRefresh } from './GarageDashboardPage.jsx'

function PageHeading({ title, busy, refresh }) {
  return <>
    <Link className="gd-back" to="/garage"><ArrowLeft size={16} aria-hidden="true" />Tableau de bord</Link>
    <div className="gd-section-title gd-page-heading"><h1>{title}</h1><GarageRefresh busy={busy} refresh={refresh} /></div>
  </>
}

function VehicleFile({ vehicleId }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    api.get(`/vehicles/${vehicleId}`, { signal: controller.signal }).then(({ data }) => {
      if (data?.vehicleId?.toLowerCase() !== vehicleId) throw new Error('La fiche reçue ne correspond pas au véhicule.')
      if (!controller.signal.aborted) setResult({ vehicle: data })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error.response?.status === 404 ? 'La fiche de ce véhicule n’est pas encore renseignée.' : error.message })
    })
    return () => controller.abort()
  }, [vehicleId])
  return <section className="gd-panel gd-file">
    <h2>{result?.vehicle ? `${result.vehicle.brand} ${result.vehicle.model}` : 'Fiche du véhicule'}</h2>
    {result?.vehicle?.public_id && <Link to={'/vehicle/' + result.vehicle.public_id}>Voir le passeport public</Link>}
    {result?.vehicle?.year && <p>Année de fabrication · {result.vehicle.year}</p>}
    {result?.vehicle?.additionalInfo && <p>{result.vehicle.additionalInfo}</p>}
    {!result && <p role="status">Chargement de la fiche…</p>}
    {result?.error && <p role="status">{result.error}</p>}
  </section>
}

export function GarageVehiclePage({ records, busy, refresh, authorization, error }) {
  const reference = useParams().reference.toLowerCase()
  const { hash } = useLocation()
  const selected = useRef(null)
  const history = records?.filter(row => row.public_id === reference || row.vehicleId === reference)
  useEffect(() => { selected.current?.scrollIntoView({ block: 'center' }) }, [records, hash])
  return <>
    <PageHeading title="Historique du véhicule" busy={busy} refresh={refresh} />
    <GarageFeedback authorization={authorization} error={error} />
    {busy && <p role="status">Chargement de l’historique…</p>}
    {history?.length === 0 && <p className="gd-empty">Aucune intervention de votre garage sur ce véhicule.</p>}
    {history?.length > 0 && <>
      <VehicleFile key={reference} vehicleId={history[0].vehicleId} />
      <section className="gd-panel"><header className="gd-panel-head"><h2>Interventions de votre garage</h2></header>
        <ol className="gd-timeline">{history.map(row => {
          const anchor = eventId(row)
          const active = hash === '#' + anchor
          return <li key={anchor} id={anchor} className={active ? 'gd-selected' : ''} ref={active ? selected : null}>
            <h3>{maintenanceTypes[row.maintenanceType] ?? `Type ${row.maintenanceType}`}</h3>
            {row.description && <p>{row.description}</p>}
            <p>{maintenanceDate.format(row.blockTimestamp * 1000)} · {row.mileage.toLocaleString('fr-FR')} km</p>
            <p>Transaction <code>{row.transactionHash}</code></p>
          </li>
        })}</ol>
      </section>
    </>}
  </>
}
