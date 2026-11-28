import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { CircleAlert, Fingerprint, LoaderCircle, Search } from 'lucide-react'
import { lookupPlate } from '../../services/plateLookup.js'
import { PublicFooter, PublicHeader } from './PublicNavigation.jsx'
import './SearchVehiclePage.css'

function VehicleSearch() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [status, setStatus] = useState('idle')
  const request = useRef(null)
  const input = useRef(null)
  const busy = status === 'loading'
  const [message, setMessage] = useState('')

  useEffect(() => () => { request.current?.abort() }, [])

  async function search(event) {
    event.preventDefault()
    if (request.current) return
    const lookup = new AbortController()
    request.current = lookup
    setStatus('loading')
    setMessage('')
    try {
      const vehicle = await lookupPlate(value, lookup.signal)
      if (!lookup.signal.aborted) navigate('/vehicle/' + vehicle.public_id)
    } catch (error) {
      if (lookup.signal.aborted) return
      const missing = error.response?.status === 404
      const invalid = error instanceof RangeError || error.response?.status === 400
      setMessage(missing ? 'Aucun véhicule trouvé' : error.message)
      setStatus(invalid ? 'invalid' : missing ? 'missing' : 'unavailable')
      if (missing || invalid) input.current.focus()
    } finally {
      if (request.current === lookup) request.current = null
    }
  }

  return <main id="contenu" className="sv-main">
    <section className="sv-hero" aria-labelledby="sv-title">
      <div className="at-container sv-hero-inner">
        <h1 id="sv-title">Vérifiez l'historique <em>de votre véhicule</em></h1>
        <p>Entrez la matricule pour découvrir son passeport numérique et consulter ses entretiens.</p>
      </div>
    </section>
    <div className="at-container sv-panel-wrap">
      <form className="sv-panel" role="search" aria-labelledby="sv-label" onSubmit={search} noValidate>
        <label id="sv-label" htmlFor="passport-id">Matricule du véhicule</label>
        <div className="sv-controls">
          <div className="sv-input">
            <Fingerprint size={24} aria-hidden="true" />
            <input id="passport-id" name="registrationNumber" ref={input} value={value} placeholder="Exemple : 230TUN2384" maxLength={64}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} required
              aria-invalid={status === 'invalid'} aria-describedby={message ? 'sv-help sv-feedback' : 'sv-help'}
              onChange={event => { request.current?.abort(); request.current = null; setMessage(''); setValue(event.target.value); setStatus('idle') }} />
          </div>
          <button type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={19} className="sv-spin" aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
            {busy ? 'Vérification en cours…' : 'Rechercher le véhicule'}
          </button>
        </div>
        <p className="sv-help" id="sv-help">Les espaces et les tirets sont acceptés.</p>
        <div aria-live="polite" aria-atomic="true">
          {busy && <p className="sv-feedback"><LoaderCircle size={17} className="sv-spin" aria-hidden="true" />Consultation du registre Ethereum…</p>}
          {message && <p id="sv-feedback" className={'sv-feedback sv-' + status}><CircleAlert size={18} aria-hidden="true" />{message}</p>}
        </div>
      </form>
    </div>
  </main>
}


export default function SearchVehiclePage() {
  return <div className="at-home sv-page">
    <a className="at-skip" href="#contenu">Aller au contenu</a>
    <PublicHeader />
    <VehicleSearch />
    <PublicFooter />
  </div>
}
