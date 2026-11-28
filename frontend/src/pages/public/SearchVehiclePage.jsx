import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { isError, isHexString } from 'ethers'
import { CircleAlert, Fingerprint, LoaderCircle, Search } from 'lucide-react'
import { getVehicleInfo } from '../../services/contractService.js'
import { PublicFooter, PublicHeader } from './PublicNavigation.jsx'
import './SearchVehiclePage.css'

const missing = 'Aucun véhicule enregistré sous cet identifiant. Vérifiez le passeport fourni par le vendeur.'
const unavailable = 'Le registre Ethereum est indisponible. Réessayez dans un instant.'
const invalid = 'Saisissez 0x suivi de 64 caractères hexadécimaux (0 à 9 et A à F).'

// VehicleRegistry signale un identifiant absent par un revert explicite.
async function readPassport(id) {
  try {
    const info = await getVehicleInfo(id)
    return info.exists ? info : null
  } catch (error) {
    const revert = error.cause ?? error
    if (isError(revert, 'CALL_EXCEPTION') && revert.reason === 'Vehicle does not exist') return null
    throw error
  }
}

function VehicleSearch() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [status, setStatus] = useState('idle')
  const request = useRef(null)
  const input = useRef(null)
  const busy = status === 'loading'
  const message = { invalid, missing, unavailable }[status]

  useEffect(() => () => { request.current = null }, [])

  async function search(event) {
    event.preventDefault()
    if (request.current) return
    const id = value.trim()
    if (!isHexString(id, 32)) {
      setStatus('invalid')
      input.current.focus()
      return
    }

    const lookup = Symbol()
    request.current = lookup
    setStatus('loading')
    try {
      const vehicle = await readPassport(id)
      if (request.current !== lookup) return
      if (vehicle) navigate('/vehicle/' + id.toLowerCase())
      else setStatus('missing')
    } catch {
      if (request.current === lookup) setStatus('unavailable')
    } finally {
      if (request.current === lookup) request.current = null
    }
  }

  return <main id="contenu" className="sv-main">
    <section className="sv-hero" aria-labelledby="sv-title">
      <div className="at-container sv-hero-inner">
        <h1 id="sv-title">Vérifiez l'historique <em>avant d'acheter.</em></h1>
        <p>Consultez les interventions et les kilométrages enregistrés sur la blockchain.</p>
      </div>
    </section>
    <div className="at-container sv-panel-wrap">
      <form className="sv-panel" role="search" aria-labelledby="sv-label" onSubmit={search} noValidate>
        <label id="sv-label" htmlFor="passport-id">Identifiant du passeport numérique</label>
        <div className="sv-controls">
          <div className="sv-input">
            <Fingerprint size={24} aria-hidden="true" />
            <input id="passport-id" name="vehicleId" ref={input} value={value} placeholder="0x…"
              autoComplete="off" autoCapitalize="none" spellCheck={false} required
              aria-invalid={status === 'invalid'} aria-describedby={message ? 'sv-help sv-feedback' : 'sv-help'}
              onChange={event => { request.current = null; setValue(event.target.value); setStatus('idle') }} />
          </div>
          <button type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={19} className="sv-spin" aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
            {busy ? 'Vérification en cours…' : 'Vérifier le véhicule'}
          </button>
        </div>
        <p className="sv-help" id="sv-help">Copiez l’identifiant commençant par 0x depuis le passeport du véhicule.</p>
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
