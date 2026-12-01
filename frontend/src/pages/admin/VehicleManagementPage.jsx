import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, CarFront, ChevronLeft, ChevronRight, CircleAlert, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import api from '../../services/api.js'
import { getAddress, ZeroAddress } from 'ethers'
import { useAuth } from '../../context/AuthContext.jsx'
import { assignVehicleOwner, ownershipInfo } from '../../services/contractService.js'
import './VehicleManagementPage.css'

function VehicleDialog({ action, vehicle, onClose, onSaved }) {
  const ref = useRef(null)
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pendingOwner, setPendingOwner] = useState(false)
  const [holder, setHolder] = useState(null)
  const [updatingContact,setUpdatingContact]=useState(false)
  const editing = action === 'edit'
  const assigning = action === 'owner'
  const { user } = useAuth()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (!assigning) return
    let active = true
    ownershipInfo(vehicle.vehicleId).then(({owner,pendingOwner}) => {
      const address = owner === ZeroAddress ? pendingOwner : owner
      if (active) { setHolder(address); setPendingOwner(owner === ZeroAddress && pendingOwner !== ZeroAddress) }
    }).catch(cause => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [assigning, vehicle.vehicleId])

  async function submit(event) {
    event.preventDefault()
    if (submitting.current || (assigning && holder !== ZeroAddress && !updatingContact)) return
    const form = new FormData(event.currentTarget)
    const url = '/admin/vehicles/' + vehicle.public_id
    const changes = {}
    if (editing) {
      const fields = new FormData(event.currentTarget)
      for (const name of ['brand', 'model']) {
        const value = fields.get(name).trim()
        if (!value) { setError('Renseignez la marque et le modèle.'); return }
        if (value !== vehicle[name]) changes[name] = value
      }
      if (fields.get('year') && Number(fields.get('year')) !== vehicle.year) changes.year = Number(fields.get('year'))
      if (!Object.keys(changes).length) { onClose(); return }
    }
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      if (assigning) {
        let address
        try { address = getAddress(updatingContact ? holder : form.get('owner').trim()) } catch { throw new Error('Adresse Ethereum du propriétaire invalide.') }
        if (address === ZeroAddress) throw new Error('Indiquez le portefeuille du propriétaire.')
        const owner={
          wallet:address,name:form.get('ownerName'),email:form.get('ownerEmail'),phone:form.get('ownerPhone'),verified:form.has('verified')
        }
        if (updatingContact) {
          await api.put(url+'/owner-contact',owner)
          onSaved('Coordonnées du propriétaire mises à jour.')
          return
        }
        await api.post(url+'/owner-assignment',{registrationNumber:form.get('registrationNumber'),owner})
        await assignVehicleOwner(vehicle.vehicleId, address, user.address)
        onSaved('Propriétaire rattaché. Son portefeuille donne accès à l’espace propriétaire.')
        return
      }
      if (editing) await api.patch(url, changes)
      else await api.delete(url)
      onSaved(editing ? 'Les informations du véhicule ont été mises à jour.' : 'La fiche a été retirée du catalogue.')
    } catch (err) {
      setError(err.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return <dialog ref={ref} className="vm-dialog" aria-labelledby="vm-dialog-title"
    onCancel={event => { event.preventDefault(); if (!submitting.current) onClose() }}>
    <h2 id="vm-dialog-title">{assigning ? 'Propriétaire du véhicule' : editing ? 'Modifier la fiche' : 'Supprimer la fiche ?'}</h2>
    <p><strong>{vehicle.brand} {vehicle.model}</strong>{vehicle.year != null && ' · ' + vehicle.year}</p>
    <p className="vm-reference">Passeport <code>{vehicle.public_id}</code></p>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {assigning ? holder === ZeroAddress || updatingContact ? <>{updatingContact ? <p>Portefeuille enregistré <code>{holder}</code></p> : <><label>Portefeuille du propriétaire<input name="owner" required placeholder="0x…" autoComplete="off" />
          <small>Vérifiez le titre de propriété et l’adresse avec le titulaire.</small></label>
          <label>Matricule à vérifier<input name="registrationNumber" required maxLength={64}/></label></>}
          <label>Nom du propriétaire<input name="ownerName" required maxLength={160}/></label>
          <label>Email du propriétaire<input type="email" name="ownerEmail" maxLength={254}/></label>
          <label>Téléphone avec indicatif (si aucun email)<input type="tel" name="ownerPhone" maxLength={40}/></label>
          <label><input type="checkbox" name="verified" required/>J’ai vérifié le titre officiel de propriété.</label></>
          : holder ? <><p>{pendingOwner ? 'Rattachement à confirmer dans l’espace propriétaire' : 'Propriétaire enregistré sur Ethereum'} <code>{holder}</code></p>
            <button type="button" className="ad-btn" onClick={()=>setUpdatingContact(true)}>Mettre à jour les coordonnées</button></>
          : !error && <p role="status">Lecture du propriétaire sur Ethereum…</p> : editing ? <>
          <label>Marque<input name="brand" defaultValue={vehicle.brand} required maxLength={160} /></label>
          <label>Modèle<input name="model" defaultValue={vehicle.model} required maxLength={160} /></label>
          <label>Année de fabrication<input name="year" type="number" defaultValue={vehicle.year ?? ''} required={vehicle.year != null}
            min={1886} max={new Date().getUTCFullYear() + 1} step="1" /></label>
        </> : <p>La fiche disparaîtra du catalogue et de la recherche publique AutoTrust. Les interventions et les preuves déjà inscrites sur Ethereum seront conservées.</p>}
        {error && <p className="ad-error" role="alert"><CircleAlert size={16} />{error}</p>}
        <div className="vm-actions">
          <button type="button" className="ad-btn" onClick={onClose}>Annuler</button>
          {(!assigning || holder === ZeroAddress || updatingContact) && <button type="submit" className={'ad-btn ' + (editing || assigning ? 'ad-primary' : 'vm-delete')}>
            {busy ? 'En cours…' : updatingContact ? 'Enregistrer les coordonnées' : assigning ? 'Confirmer avec MetaMask' : editing ? 'Enregistrer' : 'Confirmer la suppression'}
          </button>}
        </div>
      </fieldset>
    </form>
  </dialog>
}

function VehicleTable({ vehicles, onAction }) {
  return <div className="ad-table-scroll" tabIndex={0} role="region" aria-label="Résultats de la liste des véhicules">
    <table className="vm-table" aria-label="Véhicules enregistrés">
      <thead><tr><th scope="col">Véhicule</th><th scope="col">Année</th><th scope="col">Identifiant du véhicule</th>
        <th>Matricule</th><th>Propriété</th><th>Propriétaire actuel</th><th>Portefeuille</th><th>Kilométrage confirmé</th><th>Interventions</th><th scope="col">Statut de la fiche</th><th scope="col">Passeport</th><th scope="col">Actions</th></tr></thead>
      <tbody>{vehicles.map(vehicle => <tr key={vehicle.public_id}>
        <td><strong>{vehicle.brand} {vehicle.model}</strong></td>
        <td>{vehicle.year ?? 'Non renseignée'}</td>
        <td><code>{vehicle.vehicleId}</code></td>
        <td>{vehicle.registrationNumber || 'Indisponible'}</td><td>{vehicle.ownershipStatus==='OWNER_PENDING'?'En attente d’acceptation':vehicle.ownershipStatus==='OWNER_CONFIRMED'?'Confirmée':'Non vérifiée'}</td>
        <td>{vehicle.ownerName || '—'}</td><td><code>{vehicle.ownerWallet || (vehicle.pendingOwner ? 'Proposé · ' + vehicle.pendingOwner : '—')}</code></td>
        <td>{vehicle.lastMileage == null ? '—' : vehicle.lastMileage+' km'}</td><td>{vehicle.recordCount ?? '—'}</td>
        <td><span className={'vm-status ' + (vehicle.status === 'confirmed' ? 'vm-confirmed' : '')}>
          {vehicle.status === 'confirmed' ? 'Confirmée' : 'Historique sans matricule'}
        </span></td>
        <td><Link className="ad-btn" to={'/vehicle/' + vehicle.public_id}
          aria-label={'Ouvrir le passeport de ' + vehicle.brand + ' ' + vehicle.model}>Ouvrir <ArrowUpRight size={15} aria-hidden="true" /></Link></td>
        <td><div className="vm-actions">
          {vehicle.status === 'confirmed' && <button type="button" className="ad-btn" onClick={() => onAction('owner', vehicle)}>Propriétaire</button>}
          <button type="button" className="ad-btn" onClick={() => onAction('edit', vehicle)}><Pencil size={14} />Modifier</button>
          <button type="button" className="ad-btn vm-remove" onClick={() => onAction('delete', vehicle)}><Trash2 size={14} />Supprimer</button>
        </div></td>
      </tr>)}</tbody>
    </table>
  </div>
}

export default function VehicleManagementPage({ embedded = false }) {
  const [input, setInput] = useState('')
  const [ownership,setOwnership] = useState('')
  const [request, setRequest] = useState({ q: '', page: 1 })
  const [response, setResponse] = useState(null)
  const [selection, setSelection] = useState(null)
  const [notice, setNotice] = useState('')
  const current = response?.request === request ? response : null
  const result = current?.data

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api.get('/admin/vehicles', { params: request, signal }).then(({ data }) => {
      if (!Array.isArray(data?.vehicles) || !Number.isInteger(data.page) || !Number.isInteger(data.pages) ||
          !Number.isInteger(data.total)) throw new Error('La liste des véhicules est illisible.')
      if (!signal.aborted) setResponse({ request, data })
    }).catch(error => {
      if (!signal.aborted) setResponse({ request, error: error.message })
    })
    return () => controller.abort()
  }, [request])

  function search(event) {
    event.preventDefault()
    setRequest({ q: input.trim(), ownership:ownership || undefined, page: 1 })
  }

  function reset() {
    setOwnership('')
    setInput('')
    setRequest({ q: '', page: 1 })
  }

  function openAction(action, vehicle) {
    setNotice('')
    setSelection({ action, vehicle })
  }

  function saved(message) {
    setSelection(null)
    setNotice(message)
    setRequest(value => ({ ...value }))
  }

  return <>
    {!embedded && <header className="ad-page-title"><h1>Gestion des véhicules</h1>
      <Link className="ad-btn ad-primary" to="/admin/vehicles/new"><Plus size={17} />Enregistrer un véhicule</Link>
    </header>}
    {notice && <p className="ad-success vm-notice" role="status">{notice}</p>}
    <section className="ad-panel" aria-labelledby="vm-directory">
      <div className="ad-panel-head"><h2 id="vm-directory">Véhicules enregistrés</h2>
        <button type="button" className="ad-btn" disabled={!current} onClick={() => setRequest({ ...request })}>
          <RefreshCw size={15} aria-hidden="true" />Actualiser
        </button>
      </div>
      <form className="vm-search" role="search" onSubmit={search}>
        <label htmlFor="vm-query">Matricule ou référence Ethereum</label>
        <div className="vm-controls">
          <input id="vm-query" type="search" placeholder="Matricule, identifiant 0x… ou adresse de garage"
            value={input} onChange={event => setInput(event.target.value)} aria-describedby="vm-hint"
            autoComplete="off" spellCheck={false} />
          <label>Propriété<select value={ownership} onChange={e=>setOwnership(e.target.value)}><option value="">Tous les statuts</option><option value="OWNER_PENDING">En attente d’acceptation</option><option value="OWNER_CONFIRMED">Confirmée</option><option value="UNVERIFIED">Non vérifiée</option></select></label>
          <button className="ad-btn ad-primary" type="submit"><Search size={16} />Rechercher</button>
          {(input || request.q || ownership || request.ownership) && <button className="ad-btn" type="button" onClick={reset}>Effacer</button>}
        </div>
        <p id="vm-hint">Saisissez une matricule complète, l’identifiant complet du véhicule ou l’adresse d’un garage intervenant.</p>
      </form>
      {!current && <p className="ad-empty" role="status">Chargement des véhicules…</p>}
      {current?.error && <p className="ad-error" role="alert"><CircleAlert size={17} />{current.error}</p>}
      {result && (result.total ? <>
        <VehicleTable vehicles={result.vehicles} onAction={openAction} />
        <div className="vm-footer">
          <p role="status">{result.total} {result.total > 1 ? 'véhicules' : 'véhicule'}</p>
          {result.pages > 1 && <nav aria-label="Pages de véhicules">
            <button type="button" className="ad-btn" disabled={result.page === 1}
              aria-label="Page précédente" onClick={() => setRequest({ ...request, page: result.page - 1 })}><ChevronLeft size={16} /></button>
            <span>Page {result.page} sur {result.pages}</span>
            <button type="button" className="ad-btn" disabled={result.page === result.pages}
              aria-label="Page suivante" onClick={() => setRequest({ ...request, page: result.page + 1 })}><ChevronRight size={16} /></button>
          </nav>}
        </div>
      </> : <p className="ad-empty" role="status"><CarFront size={25} aria-hidden="true" />
        {request.q || request.ownership ? 'Aucun véhicule trouvé pour cette recherche.' : 'Aucun véhicule enregistré.'}
      </p>)}
    </section>
    {selection && <VehicleDialog {...selection} onClose={() => setSelection(null)} onSaved={saved} />}
  </>
}
