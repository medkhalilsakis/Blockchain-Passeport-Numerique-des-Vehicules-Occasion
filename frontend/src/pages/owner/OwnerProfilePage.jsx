import { useEffect, useRef, useState } from 'react'
import { Check, Save, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'

export default function OwnerProfilePage() {
  const { user } = useAuth()
  const [loaded, setLoaded] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const saveRequest = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    api.get('/owner/profile', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setLoaded({ owner: data.owner })
    }).catch(error => {
      if (!controller.signal.aborted) setLoaded({ error: error.message })
    })
    return () => {
      controller.abort()
      saveRequest.current?.abort()
    }
  }, [attempt])

  async function save(event) {
    event.preventDefault()
    if (saveRequest.current) return
    const contact = Object.fromEntries([...new FormData(event.currentTarget)].map(([field, value]) => [field, value.trim()]))
    if (!contact.email && !contact.phone) {
      setFeedback({ error: 'Indiquez un email ou un numéro de téléphone.' })
      return
    }
    const controller = new AbortController()
    saveRequest.current = controller
    setBusy(true)
    setFeedback(null)
    try {
      const { data } = await api.put('/owner/profile', contact, { signal: controller.signal })
      if (!controller.signal.aborted) {
        setLoaded({ owner: data.owner })
        setFeedback({ saved: true })
      }
    } catch (error) {
      if (!controller.signal.aborted) setFeedback({ error: error.message })
    } finally {
      saveRequest.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const profile = loaded?.owner ?? {}
  return (
    <div className="owner-page">
      <header className="owner-page-heading"><h1>Mes coordonnées</h1></header>
      {!loaded && <p role="status">Chargement du profil…</p>}
      {loaded?.error && <div className="owner-card owner-profile-card">
        <p role="alert">{loaded.error}</p>
        <button className="owner-button" type="button" onClick={() => { setLoaded(null); setAttempt(value => value + 1) }}>Réessayer</button>
      </div>}
      {loaded && !loaded.error && <div className="owner-profile-grid">
        <form className="owner-card owner-profile-card" onSubmit={save} key={profile.wallet ?? user.address}>
          <fieldset disabled={busy}>
            <legend>Identité et contact</legend>
            <div className="owner-fields">
              <label className="owner-full">Nom complet<input name="name" defaultValue={profile.name} autoComplete="name" required maxLength={160} /></label>
              <label>Email<input name="email" type="email" defaultValue={profile.email} autoComplete="email" maxLength={254} /></label>
              <label>Téléphone avec indicatif<input name="phone" type="tel" defaultValue={profile.phone} autoComplete="tel" maxLength={40} /></label>
            </div>
          </fieldset>
          <fieldset disabled={busy}>
            <legend>Adresse postale <small>facultative</small></legend>
            <div className="owner-fields">
              <label className="owner-full">Rue et numéro<input name="street" defaultValue={profile.street} autoComplete="address-line1" maxLength={240} /></label>
              <label>Ville<input name="city" defaultValue={profile.city} autoComplete="address-level2" maxLength={100} /></label>
              <label>Code postal<input name="postalCode" defaultValue={profile.postalCode} autoComplete="postal-code" maxLength={20} /></label>
            </div>
          </fieldset>
          <div className="owner-profile-actions">
            <button className="owner-button" type="submit" disabled={busy}><Save size={16} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'Enregistrer mes coordonnées'}</button>
            {feedback?.saved && <span role="status"><Check size={17} aria-hidden="true" /> Coordonnées enregistrées.</span>}
          </div>
          {feedback?.error && <p role="alert">{feedback.error}</p>}
        </form>
        <aside className="owner-card owner-profile-wallet">
          <span className="owner-icon"><Wallet size={21} aria-hidden="true" /></span>
          <h2>Portefeuille MetaMask</h2>
          <code>{user.address}</code>
          <p><ShieldCheck size={17} aria-hidden="true" /> Vos coordonnées restent privées.</p>
        </aside>
      </div>}
    </div>
  )
}
