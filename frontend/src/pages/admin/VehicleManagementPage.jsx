import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, CarFront, ChevronLeft, ChevronRight, CircleAlert, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import api from '../../services/api.js'
import './VehicleManagementPage.css'

function VehicleDialog({ action, vehicle, onClose, onSaved }) {
  const ref = useRef(null)
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const editing = action === 'edit'
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (submitting.current) return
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
    <h2 id="vm-dialog-title">{editing ? 'Modifier la fiche' : 'Supprimer la fiche ?'}</h2>
    <p><strong>{vehicle.brand} {vehicle.model}</strong>{vehicle.year != null && ' · ' + vehicle.year}</p>
    <p className="vm-reference">Passeport <code>{vehicle.public_id}</code></p>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {editing ? <>
          <label>Marque<input name="brand" defaultValue={vehicle.brand} required maxLength={160} /></label>
          <label>Modèle<input name="model" defaultValue={vehicle.model} required maxLength={160} /></label>
          <label>Année de fabrication<input name="year" type="number" defaultValue={vehicle.year ?? ''} required={vehicle.year != null}
            min={1886} max={new Date().getUTCFullYear() + 1} step="1" /></label>
        </> : <p>La fiche disparaîtra du catalogue et de la recherche publique AutoTrust. Les interventions et les preuves déjà inscrites sur Ethereum seront conservées.</p>}
        {error && <p className="ad-error" role="alert"><CircleAlert size={16} />{error}</p>}
        <div className="vm-actions">
          <button type="button" className="ad-btn" onClick={onClose}>Annuler</button>
          <button type="submit" className={'ad-btn ' + (editing ? 'ad-primary' : 'vm-delete')}>
            {busy ? 'En cours…' : editing ? 'Enregistrer' : 'Confirmer la suppression'}
          </button>
        </div>
      </fieldset>
    </form>
  </dialog>
}

function VehicleTable({ vehicles, onAction }) {
  return <div className="ad-table-scroll" tabIndex={0} role="region" aria-label="Résultats de la liste des véhicules">
    <table className="vm-table" aria-label="Véhicules enregistrés">
      <thead><tr><th scope="col">Véhicule</th><th scope="col">Année</th><th scope="col">Identifiant du véhicule</th>
        <th scope="col">Statut de la fiche</th><th scope="col">Passeport</th><th scope="col">Actions</th></tr></thead>
      <tbody>{vehicles.map(vehicle => <tr key={vehicle.public_id}>
        <td><strong>{vehicle.brand} {vehicle.model}</strong></td>
        <td>{vehicle.year ?? 'Non renseignée'}</td>
        <td><code>{vehicle.vehicleId}</code></td>
        <td><span className={'vm-status ' + (vehicle.status === 'confirmed' ? 'vm-confirmed' : '')}>
          {vehicle.status === 'confirmed' ? 'Confirmée' : 'Historique sans matricule'}
        </span></td>
        <td><Link className="ad-btn" to={'/vehicle/' + vehicle.public_id}
          aria-label={'Ouvrir le passeport de ' + vehicle.brand + ' ' + vehicle.model}>Ouvrir <ArrowUpRight size={15} aria-hidden="true" /></Link></td>
        <td><div className="vm-actions">
          <button type="button" className="ad-btn" onClick={() => onAction('edit', vehicle)}><Pencil size={14} />Modifier</button>
          <button type="button" className="ad-btn vm-remove" onClick={() => onAction('delete', vehicle)}><Trash2 size={14} />Supprimer</button>
        </div></td>
      </tr>)}</tbody>
    </table>
  </div>
}

export default function VehicleManagementPage() {
  const [input, setInput] = useState('')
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
    setRequest({ q: input.trim(), page: 1 })
  }

  function reset() {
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
    <header className="ad-page-title"><h1>Gestion des véhicules</h1>
      <Link className="ad-btn ad-primary" to="/admin/vehicles/new"><Plus size={17} />Enregistrer un véhicule</Link>
    </header>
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
          <button className="ad-btn ad-primary" type="submit"><Search size={16} />Rechercher</button>
          {(input || request.q) && <button className="ad-btn" type="button" onClick={reset}>Effacer</button>}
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
        {request.q ? 'Aucun véhicule trouvé pour cette recherche.' : 'Aucun véhicule enregistré.'}
      </p>)}
    </section>
    {selection && <VehicleDialog {...selection} onClose={() => setSelection(null)} onSaved={saved} />}
  </>
}
