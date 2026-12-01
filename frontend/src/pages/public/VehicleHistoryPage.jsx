import { statusLabels } from '../../utils/maintenanceStatus.js'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { isError, isHexString, sha256 } from 'ethers'
import { ArrowLeft, BadgeCheck, Blocks, CalendarDays, CheckCircle2, CircleAlert, Clock3, Download, FileCheck2, Fingerprint, Gauge, RefreshCw, Wrench } from 'lucide-react'
import api, { getToken, onTokenCleared } from '../../services/api.js'
import { getPassportEvents, getPassportHistory } from '../../services/contractService.js'
import { getPassportExtras, passportTimeline } from '../../services/vehiclePassport.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'
import { PublicFooter, PublicHeader } from './PublicNavigation.jsx'
import './VehicleHistoryPage.css'

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
const date = timestamp => dateFormat.format(new Date(Number(timestamp) * 1000))
const km = value => value.toLocaleString('fr-FR') + ' km'
const emptyList = []

function DocumentCheck({ record }) {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const request = useRef(null)
  useEffect(() => () => { request.current?.abort() }, [])

  async function compare(download) {
    if (request.current || (!download && !file)) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setResult(null)
    try {
      let bytes, mime
      if (download) {
        const response = await api.get('/documents/' + record.documentId + '/download',
          { responseType: 'arraybuffer', signal: controller.signal })
        bytes = response.data
        mime = response.headers['content-type']?.split(';')[0]
      } else bytes = await file.arrayBuffer()
      if (controller.signal.aborted) return
      const hash = sha256(new Uint8Array(bytes))
      if (hash !== record.hash) {
        setResult({ hash, message: 'Empreinte différente de celle inscrite sur Ethereum.' })
        return
      }
      if (download) {
        const extensions = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
        const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
        const link = document.createElement('a')
        link.href = url
        link.download = 'justificatif-' + record.documentId + '.' + (extensions[mime] ?? 'bin')
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      setResult({ hash, match: true, message: download ? 'Empreinte conforme. Téléchargement lancé.' : 'L’empreinte du fichier correspond à celle de l’intervention.' })
    } catch (error) {
      if (controller.signal.aborted) return
      let message = 'Lecture du fichier impossible.'
      if (download) {
        const status = error.response?.status
        message = status === 401 || status === 403 ? 'Accès au document refusé. Vérifiez votre session.'
          : status === 404 ? 'Le justificatif est introuvable.' : 'Document inaccessible. Réessayez lorsque l’API sera disponible.'
      }
      setResult({ message })
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false) }
    }
  }

  return <div className="vh-check">
    <p className="vh-caption">Empreinte inscrite sur Ethereum</p><code>{record.hash}</code>
    <form onSubmit={e => { e.preventDefault(); void compare(false) }}>
      <label>Votre copie du justificatif
        <input type="file" disabled={busy} onChange={e => { setFile(e.target.files[0] ?? null); setResult(null) }} />
      </label>
      <button className="vh-button vh-primary" disabled={!file || busy}><Fingerprint size={17} />Comparer les empreintes</button>
    </form>
    <p className="vh-note">La comparaison SHA-256 s’effectue dans votre navigateur.</p>
    {record.documentId ? <button className="vh-button" type="button" disabled={busy} onClick={() => void compare(true)}><Download size={16} />Télécharger le justificatif</button>
      : <p className="vh-note">Aucun téléchargement disponible pour cette session.</p>}
    <div role="status" aria-live="polite">
      {busy && <p>Lecture du justificatif…</p>}
      {result && <div className={'vh-result ' + (result.match ? 'is-match' : 'is-warning')}>
        <strong>{result.message}</strong>{result.hash && <><span>SHA-256 calculé</span><code>{result.hash}</code></>}
      </div>}
    </div>
  </div>
}

function Timeline({ timeline }) {
  return <section className="vh-card">
    <h2><Clock3 />Historique des interventions</h2>
    {timeline.length ? <ol className="vh-timeline">{timeline.map(row => <li key={row.index}>
      <span className="vh-marker"><Wrench size={14} /></span>
      <p className="vh-date">{date(row.timestamp)}</p>
      <div className="vh-row-title"><h3>{maintenanceTypes[row.type]}</h3><strong><Gauge size={16} />{km(row.mileage)} déclarés</strong></div>
      <p className="vh-badge">{statusLabels[row.status]}</p>
      {row.decisionTimestamp>0n && <p>Décision du {date(row.decisionTimestamp)} · <code>{row.decisionBy}</code></p>}
      {row.status==='REJECTED' && <p>Empreinte du motif · <code>{row.reasonHash}</code></p>}
      {row.description && <p className="vh-description">{row.description}</p>}
      <dl className="vh-fields"><dt>Garage déclarant</dt><dd>{row.garageName || 'Nom non renseigné'}</dd>
        <dt>Adresse du garage</dt><dd><code>{row.garage}</code></dd>
        <dt>Transaction de déclaration</dt><dd><code>{row.transaction ?? 'Indisponible'}</code></dd>
        {row.decisionTimestamp>0n && <><dt>Transaction de décision</dt><dd><code>{row.decisionTransaction ?? 'Indisponible'}</code></dd></>}
        <dt>Empreinte du justificatif</dt><dd><code>{row.hash}</code></dd></dl>
    </li>)}</ol> : <p>Aucune intervention enregistrée sur Ethereum pour ce véhicule.</p>}
  </section>
}

function Report({ publicId, retry }) {
  const navigate = useNavigate()
  const oldLink = isHexString(publicId, 32)
  const valid = oldLink || /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(publicId)
  const [state, setState] = useState({})
  const [selection, setSelection] = useState(0)
  const heading = useRef(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    if (!valid) return
    const controller = new AbortController()
    const { signal } = controller
    function update(fields) {
      if (!signal.aborted) setState(previous => ({ ...previous, ...fields }))
    }
    async function read() {
      let chain, id, meta
      try {
        if (oldLink) {
          const { data } = await api.get('/vehicles/' + publicId, { signal })
          if (!signal.aborted) navigate('/vehicle/' + data.public_id, { replace: true })
          return
        }
        const { data } = await api.get('/vehicles/public/' + publicId, { signal })
        if (data.public_id !== publicId || !isHexString(data.vehicleId, 32) || !data.contractAddress) throw new Error('Réponse de passeport invalide.')
        meta = data
        id = data.vehicleId.toLowerCase()
        update({ vehicles: { data } })
      } catch (error) {
        update({ apiError: error.response?.status === 404 ? 'Aucun véhicule trouvé' : error.message })
        return
      }
      if (signal.aborted) return
      getPassportExtras('maintenance', id, signal).then(maintenance => update({ maintenance }))
      try {
        chain = await getPassportHistory(id, signal, meta.contractAddress)
        if (!chain) { update({ missing: true }); return }
        if (signal.aborted) return
        update({ chain })
      } catch (error) {
        const cause = error.cause ?? error
        update(isError(cause, 'CALL_EXCEPTION') && cause.reason === 'Vehicle does not exist' ? { missing: true } : { rpcError: true })
        return
      }
      try { update({ events: await getPassportEvents(id, chain, signal, meta.sourceRegistry) }) }
      catch { update({ eventError: true }) }
    }
    void read()
    return () => controller.abort()
  }, [publicId, valid, oldLink, navigate])
  const { chain, vehicles, maintenance, events } = state
  const meta = vehicles?.data
  const fieldFallback = !vehicles ? 'Chargement…' : vehicles.unavailable ? 'Indisponible' : null
  const timeline = useMemo(() => passportTimeline(chain?.records ?? emptyList, events ?? emptyList, maintenance?.data?.records ?? emptyList),
    [chain, events, maintenance])
  const record = timeline[selection]
  const registration = events?.find(event => event.name === 'VehicleRegistered')
  const updated = timeline.at(-1)?.timestamp ?? registration?.args.timestamp
  const garages = [...new Set(timeline.map(row => row.garage))]
  const transactions = [...new Set(timeline.flatMap(row => [row.transaction,row.decisionTransaction]).filter(Boolean))]
  const problem = !valid ? 'Lien de passeport invalide.'
    : state.apiError ? state.apiError
    : state.missing ? (meta?.status === 'legacy_unmapped'
      ? 'La fiche historique est conservée. La preuve de ce véhicule est introuvable dans le registre Ethereum actuellement accessible.'
      : 'La preuve de ce véhicule est introuvable dans le registre Ethereum.')
    : state.rpcError ? 'Le registre Ethereum est indisponible. L’historique n’a pas pu être vérifié.' : ''
  return <main className="vh-main" id="contenu">
    <header className="vh-banner"><div className="at-container">
      <Link to="/search"><ArrowLeft size={17} />Rechercher un véhicule</Link>
      <h1 ref={heading} tabIndex={-1}>Passeport <em>numérique</em></h1>
      {!oldLink && valid && <><p>Référence publique du passeport</p><code>{publicId}</code></>}
      {meta?.status === 'legacy_unmapped' && <p>Véhicule historique sans matricule associée · {meta.brand} {meta.model} {meta.year}</p>}
    </div></header>
    <div className="at-container vh-body">
      {problem ? <div className="vh-card vh-message" role="alert"><CircleAlert /><p>{problem}</p>{(state.rpcError || state.apiError) && <button className="vh-button" onClick={retry}>Réessayer</button>}</div>
        : !chain ? <div className="vh-card" role="status">Lecture du véhicule et de ses interventions sur Ethereum…</div>
        : <>
          <div className="vh-summary">
            <section className="vh-card"><h2><Gauge />Informations du véhicule</h2>
              <dl className="vh-specs"><div><dt>Matricule</dt><dd>{meta?.registrationNumber || 'Indisponible'}</dd></div><div><dt>Marque</dt><dd>{meta?.brand || fieldFallback || 'Non renseignée'}</dd></div>
                <div><dt>Modèle</dt><dd>{meta?.model || fieldFallback || 'Non renseigné'}</dd></div>
                <div><dt>Année</dt><dd>{meta?.year ?? fieldFallback ?? 'Non renseignée'}</dd></div></dl>
              <dl className="vh-metrics"><div><dt>Dernier kilométrage approuvé par le propriétaire</dt><dd>{timeline.some(r=>r.status==='APPROVED') ? km(chain.lastMileage) : 'Aucun relevé approuvé'}</dd></div>
                <div><dt>Interventions</dt><dd>{chain.count.toLocaleString('fr-FR')}</dd></div></dl>
              {timeline.some(r=>r.status==='HISTORICAL') && <p>Dernier relevé historique · {km(timeline.filter(r=>r.status==='HISTORICAL').at(-1).mileage)}. Attestation du propriétaire inconnue pour ces archives.</p>}
              <p className="vh-note">Le garage déclare le relevé. La signature du propriétaire constitue une seconde attestation. L’exactitude physique du compteur reste à vérifier.</p>
              {!vehicles && <p role="status">Chargement de la fiche AutoTrust…</p>}
              {vehicles?.unavailable && <p role="status">Fiche indisponible. L’API AutoTrust n’a pas pu fournir les données complémentaires.</p>}
              {vehicles?.missing && <p>La fiche complémentaire de ce véhicule n’est pas renseignée.</p>}
            </section>
            <section className="vh-card vh-status"><h2><BadgeCheck />État du passeport</h2>
              <p className="vh-badge"><CheckCircle2 size={16} />Véhicule enregistré</p>
              <p><CheckCircle2 size={16} />Historique blockchain consulté</p>
              <p><FileCheck2 size={16} />Interventions approuvées <strong>{timeline.filter(r=>r.status==='APPROVED').length.toLocaleString('fr-FR')}</strong></p>
              <p><CalendarDays size={16} /><span>Dernière mise à jour du passeport<br /><strong>{updated != null ? date(updated) : events || state.eventError ? 'Date indisponible' : 'Lecture du journal…'}</strong></span></p>
              <button type="button" className="vh-button" onClick={retry}><RefreshCw size={15} />Actualiser</button>
            </section>
          </div>
          {maintenance?.unavailable && <p className="vh-notice" role="status">Les compléments des interventions sont indisponibles. Les relevés ci-dessous proviennent du contrat.</p>}
          {(maintenance?.missing || maintenance?.data?.records.length === 0) && chain.count > 0n &&
            <p className="vh-notice">Aucune information complémentaire indexée pour ces interventions.</p>}
          <Timeline timeline={timeline} />
          <section className="vh-card vh-docs"><h2><Fingerprint />Vérification documentaire</h2>
            {record ? <>
              <label>Intervention à vérifier<select value={selection} onChange={e => setSelection(Number(e.target.value))}>
                {timeline.map(row => <option key={row.index} value={row.index}>{row.index + 1} · {date(row.timestamp)} · {maintenanceTypes[row.type]} · {km(row.mileage)}</option>)}
              </select></label>
              <DocumentCheck key={selection} record={record} />
            </> : <p>Aucune empreinte de justificatif enregistrée.</p>}
          </section>
          <section className="vh-card vh-blockchain"><h2><Blocks />Informations blockchain</h2>
            <dl className="vh-fields">
              <dt>Réseau utilisé</dt><dd>Hardhat Local · Chain ID {chain.chainId}</dd>
              <dt>Adresse du smart contract</dt><dd><code>{chain.address}</code></dd>
              <dt>Bloc consulté</dt><dd>{chain.blockNumber.toLocaleString('fr-FR')} · {date(chain.blockTimestamp)}</dd>
              <dt>Garages signataires</dt><dd>{garages.length ? garages.map(address => <code key={address}>{address}</code>) : 'Aucun garage intervenu'}</dd>
              <dt>Transaction d’enregistrement du véhicule</dt><dd><code>{registration?.hash ?? (events || state.eventError ? 'Indisponible' : 'Lecture du journal…')}</code></dd>
              <dt>Transactions des interventions</dt><dd>{transactions.length ? transactions.map(hash => <code key={hash}>{hash}</code>)
                : !timeline.length ? 'Aucune transaction d’intervention' : events || state.eventError ? 'Indisponibles' : 'Lecture du journal…'}</dd>
            </dl>
            {state.eventError && <p role="status">Le journal des transactions est indisponible. Vous pouvez actualiser le passeport.</p>}
          </section>
        </>}
    </div>
  </main>
}

export default function VehicleHistoryPage() {
  const { publicId } = useParams()
  const token = useSyncExternalStore(onTokenCleared, getToken)
  const [revision, setRevision] = useState(0)
  return <div className="at-home vh-page">
    <a href="#contenu" className="at-skip">Aller au contenu</a>
    <PublicHeader />
    <Report key={[publicId, token, revision].join('/')} publicId={publicId} retry={() => setRevision(n => n + 1)} />
    <PublicFooter />
  </div>
}
