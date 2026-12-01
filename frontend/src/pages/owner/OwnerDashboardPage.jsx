import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight, CarFront, CircleCheck, ClipboardList, Gauge, RefreshCw, Wrench } from 'lucide-react'
import api from '../../services/api.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'

const number = new Intl.NumberFormat('fr-FR')
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' })

function ReviewRow({ vehicle }) {
  const request = vehicle.request
  const title = vehicle.active ? maintenanceTypes[request?.maintenanceType] ?? 'Intervention du garage' : 'Rattachement à confirmer'
  const details = [vehicle.brand + ' ' + vehicle.model, request?.garageName, request?.submittedAt && date.format(request.submittedAt * 1000)]
    .filter(Boolean).join(' · ')
  return (
    <li className="owner-review-row">
      <span className="owner-icon owner-icon-pending"><Wrench size={20} aria-hidden="true" /></span>
      <div><strong>{title}</strong><p>{details}</p></div>
      {request
        ? <Link className="owner-button" to={'/owner/requests/' + request.id}>
            {vehicle.active ? 'Examiner l’intervention' : 'Confirmer le rattachement'} <ArrowRight size={16} aria-hidden="true" />
          </Link>
        : <span className="owner-muted">Indexation en cours</span>}
    </li>
  )
}

function VehicleCard({ vehicle }) {
  return (
    <article className="owner-card owner-vehicle">
      <div className="owner-vehicle-title">
        <span className="owner-icon"><CarFront size={22} aria-hidden="true" /></span>
        <div><h3>{vehicle.brand} {vehicle.model}</h3>{vehicle.year && <p>{vehicle.year}</p>}</div>
      </div>
      <dl>
        <div><dt>Immatriculation</dt><dd><span className="owner-plate">{vehicle.registrationNumber ?? 'Indisponible'}</span></dd></div>
        <div><dt><Gauge size={15} aria-hidden="true" /> Kilométrage confirmé</dt><dd>{number.format(BigInt(vehicle.lastMileage))} km</dd></div>
      </dl>
      <Link className="owner-passport" to={'/vehicle/' + vehicle.publicId}>Voir le passeport <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </article>
  )
}

export default function OwnerDashboardPage() {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api.get('/owner/dashboard', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult(data)
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error.message })
    })
    return () => controller.abort()
  }, [revision])

  function refresh() {
    setResult(null)
    setRevision(value => value + 1)
  }

  const vehicles = result?.vehicles
  const queue = vehicles?.filter(vehicle => vehicle.hasRequest)
  const unverified = result?.unverifiedCount ?? 0
  return (
    <div className="owner-page">
      <header className="owner-hero">
        <div className="owner-hero-heading">
          <div><p>Espace propriétaire</p><h1>Mes véhicules</h1></div>
          <button className="owner-button owner-refresh" type="button" onClick={refresh} disabled={!result}>
            <RefreshCw size={16} aria-hidden="true" /> Actualiser
          </button>
        </div>
        {vehicles && <dl className="owner-stats">
          <div><dt><CarFront size={16} aria-hidden="true" /> Véhicules enregistrés</dt><dd>{number.format(vehicles.length)}</dd></div>
          <div><dt><ClipboardList size={16} aria-hidden="true" /> Demandes à traiter</dt><dd>{number.format(queue.length)}</dd></div>
        </dl>}
      </header>
      {!result && <p className="owner-message" role="status">Chargement des véhicules…</p>}
      {result?.error && <p className="owner-message" role="alert">{result.error}</p>}
      {unverified > 0 && <div className="owner-card owner-empty owner-section" role="status">
        {unverified === 1 ? 'Une fiche enregistrée nécessite son registre d’origine pour être affichée.' :
          number.format(unverified) + ' fiches enregistrées nécessitent leur registre d’origine pour être affichées.'}
      </div>}
      {vehicles && <>
        <section className="owner-section" aria-labelledby="owner-review-heading">
          <h2 id="owner-review-heading">Demandes à traiter</h2>
          {queue.length
            ? <ul className="owner-card owner-queue">{queue.map(vehicle => <ReviewRow key={vehicle.publicId} vehicle={vehicle} />)}</ul>
            : <p className="owner-card owner-empty"><CircleCheck size={21} aria-hidden="true" /> Aucune intervention à examiner.</p>}
        </section>
        <section className="owner-section" aria-labelledby="owner-vehicles-heading">
          <h2 id="owner-vehicles-heading">Véhicules enregistrés</h2>
          {vehicles.length ? <div className="owner-vehicles">{vehicles.map(vehicle => <VehicleCard key={vehicle.publicId} vehicle={vehicle} />)}</div> :
            <p className="owner-card owner-empty">Aucun véhicule vérifié sur le registre connecté.</p>}
        </section>
      </>}
    </div>
  )
}
