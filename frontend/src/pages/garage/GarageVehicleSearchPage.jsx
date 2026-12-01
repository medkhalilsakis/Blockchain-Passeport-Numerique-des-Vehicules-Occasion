import { useState } from 'react'
import { Link } from 'react-router'
import { Search } from 'lucide-react'
import { getAddress } from 'ethers'
import api from '../../services/api.js'
import { getVehicleInfo, ownershipInfo } from '../../services/contractService.js'
import './AddMaintenancePage.css'

export default function GarageVehicleSearchPage({ authorization, address }) {
  const [plate,setPlate] = useState('')
  const [result,setResult] = useState(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function search(event) {
    event.preventDefault()
    if (busy || authorization !== 'authorized') return
    setResult(null)
    setError('')
    setBusy(true)
    try {
      const {data} = await api.get('/garage/vehicles/lookup',{params:{registrationNumber:plate}})
      const [info,ownership] = await Promise.all([getVehicleInfo(data.vehicleId),ownershipInfo(data.vehicleId)])
      if (!info.exists) throw new Error('Véhicule introuvable sur le registre.')
      const unavailable = !ownership.ownershipAccepted ? 'Association du propriétaire en attente.'
        : ownership.pendingIndexPlusOne > 0n ? 'Une intervention attend une décision.'
        : getAddress(address) === ownership.owner ? 'Un autre garage doit déclarer cette intervention.' : ''
      setResult({...data, mileage:info.lastMileage.toLocaleString('fr-FR'),unavailable,plate})
    } catch (cause) { setError(cause.message) }
    finally { setBusy(false) }
  }
  return <section className="am-card"><h1>Rechercher un véhicule</h1>
    <form onSubmit={search}><label>Matricule tunisienne<input required maxLength={64} value={plate}
      onChange={event=>{setPlate(event.target.value);setResult(null);setError('')}} disabled={busy}/></label>
      <button className="gd-button gd-primary" disabled={busy || authorization!=='authorized'}><Search size={16}/>{busy?'Vérification…':'Rechercher'}</button></form>
    {authorization!=='authorized' && <p role="status">L’accès nécessite l’autorisation du registre.</p>}
    {error && <p role="alert">{error}</p>}
    {result && <article><h2>{result.brand} {result.model}</h2><p>Dernier kilométrage confirmé · {result.mileage} km</p>
      <Link className="gd-button" to={'/vehicle/'+result.public_id}>Consulter le passeport</Link>
      {result.unavailable ? <p>{result.unavailable}</p> : <Link className="gd-button gd-primary" to="/garage/maintenance/new" state={{registrationNumber:result.plate}}>Ajouter une intervention</Link>}
    </article>}
  </section>
}
