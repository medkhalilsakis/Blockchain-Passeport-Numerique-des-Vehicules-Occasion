import api from '../../services/api.js'
import { lookupPlate } from '../../services/plateLookup.js'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, ArrowRight, CarFront, Check, CheckCircle2, CircleAlert, FileText, Gauge, LoaderCircle, RefreshCw, Upload, Wallet } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import { eventId, getGarageHistory } from '../../services/garageMaintenance.js'
import { checkVehicle, clearSubmission, inspectFile, prepareMaintenanceRetry, submissionState, subscribeSubmission, submitMaintenance, uploadProof, validateWork, verifyMaintenanceReceipt } from '../../services/maintenanceSubmission.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'
import { GarageFeedback } from './GarageDashboardPage.jsx'
import './AddMaintenancePage.css'

const steps = ['Passeport', 'Intervention', 'Justificatif', 'Signature', 'Suivi']
const emptyWork = { mileage: '', maintenanceType: '', description: '' }
const receiptMessages = {
  checking: ['Vérification du reçu', 'Consultation de Hardhat Local pour cette tentative.'],
  confirmed: ['Transaction confirmée sur Ethereum', 'Le reçu contient l’événement MaintenanceAdded de cette intervention.'],
  pending: ['Transaction en attente', 'Le nœud connaît cette transaction et attend son inclusion dans un bloc.'],
  failed: ['Transaction échouée sur Ethereum', 'Le reçu indique un échec. Cette tentative n’a enregistré aucune intervention.'],
  missing: ['Transaction introuvable sur Hardhat Local', 'Aucune transaction ni aucun reçu pour ce hash. Vérifiez le réseau et l’activité de MetaMask avant toute nouvelle signature.'],
  mismatch: ['Intervention non confirmée', 'Le reçu ne correspond pas à cette intervention du garage.'],
  superseded: ['Nonce déjà utilisé', 'Le nœud ne retrouve ni le hash initial ni une autre transaction correspondant à cette intervention au même nonce.'],
  unknown: ['Confirmation non vérifiée', 'Le reçu n’a pas pu être vérifié sur Hardhat Local. Vous pouvez relancer sa lecture.'],
}

function IndexStatus({ job, refresh }) {
  const [result, setResult] = useState({ message: 'Vérification de l’indexation…' })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer
    const delays = [2500, 5000, 10000, 15000]
    async function poll(attempt) {
      try {
        const records = await getGarageHistory(job.garage, controller.signal)
        if (controller.signal.aborted) return
        const found = records.find(row => row.transactionHash.toLowerCase() === job.transactionHash.toLowerCase() &&
          row.logIndex === job.logIndex && row.vehicleId === job.vehicleId &&
          row.detailsHash === job.documentHash && row.mileage === BigInt(job.mileage) && row.maintenanceType === job.maintenanceType)
        if (found) {
          setResult({ message: 'Intervention indexée', record: found })
          refresh()
          return
        }
        setResult({ message: 'En attente d’indexation par AutoTrust.' })
      } catch (error) {
        if (controller.signal.aborted) return
        setResult({ message: 'Indexation non vérifiée. ' + error.message })
      }
      if (attempt < delays.length) timer = setTimeout(() => void poll(attempt + 1), delays[attempt])
    }
    void poll(0)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [job, revision, refresh])
  return <div className="am-index">
    <h3>Indexation dans AutoTrust</h3>
    <p role="status">{result.message}</p>
    {result.record
      ? <Link className="gd-button" to={`/garage/vehicules/${job.public_id ?? result.record.public_id ?? job.vehicleId}#${eventId(result.record)}`}>Consulter l’intervention <ArrowRight size={15} /></Link>
      : <button type="button" className="gd-button" onClick={() => setRevision(n => n + 1)}><RefreshCw size={15} />Vérifier l’indexation</button>}
  </div>
}

function VehicleSummary({ vehicle, job }) {
  return <aside className="am-summary" aria-labelledby="am-summary-title">
    <div className="am-summary-photo" aria-hidden="true" />
    <div className="am-summary-body"><span className="am-car"><CarFront size={22} /></span>
      <h2 id="am-summary-title">Résumé du véhicule</h2>
      {vehicle ? <dl>
        <dt>Passeport</dt><dd>{vehicle.public_id || 'Véhicule vérifié'}</dd>
        <dt><Gauge size={15} />Dernier relevé vérifié</dt><dd className="am-reading">{BigInt(vehicle.lastMileage).toLocaleString('fr-FR')} <small>km</small></dd>
        <dt>Interventions au moment du relevé</dt><dd>{BigInt(vehicle.recordCount).toLocaleString('fr-FR')}</dd>
        {job && <><dt>Identifiant du justificatif</dt><dd><code>{job.documentId}</code></dd></>}
      </dl> : <p>Vérifiez le passeport pour consulter son dernier kilométrage sur Ethereum.</p>}
    </div>
  </aside>
}

export default function AddMaintenancePage({ authorization, error: accessError, refresh }) {
  const { user } = useAuth()
  const key = `autotrust.maintenance.${user.chainId}.${import.meta.env.VITE_CONTRACT_ADDRESS}.${user.address}`
  const { job, busy, error: actionError } = useSyncExternalStore(subscribeSubmission, () => submissionState(key))
  const [step, setStep] = useState(1)
  const [params] = useSearchParams()
  const selected = params.get('vehicle')
  const [id, setId] = useState('')
  const [vehicle, setVehicle] = useState(null)
  const [work, setWork] = useState(emptyWork)
  const [proof, setProof] = useState(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [readingFile, setReadingFile] = useState(false)
  const fileVersion = useRef(0)
  const [initialJob] = useState(job)
  const initialHash = initialJob?.submittedHash ?? initialJob?.transactionHash
  const active = job ? (job.transactionHash ? 5 : 4) : step
  const blocked = !user.authorizedGarage || authorization !== 'authorized' || Boolean(busy) || checking || readingFile

  useEffect(() => () => { fileVersion.current++ }, [])
  useEffect(() => () => { if (proof) URL.revokeObjectURL(proof.url) }, [proof])
  useEffect(() => {
    function check() { void verifyMaintenanceReceipt(key) }
    function onVisible() { if (document.visibilityState === 'visible') check() }
    check()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [key])

  function editWork(field, value) {
    setWork(previous => ({ ...previous, [field]: value }))
    setError('')
  }

  async function chooseFile(file) {
    const version = ++fileVersion.current
    setProof(null); setError(''); setReadingFile(Boolean(file))
    if (!file) return
    try {
      const inspected = await inspectFile(file)
      if (fileVersion.current === version) setProof({ ...inspected, url: URL.createObjectURL(inspected.file) })
    } catch (cause) {
      if (fileVersion.current === version) setError(cause.message)
    } finally { if (fileVersion.current === version) setReadingFile(false) }
  }

  async function next(event) {
    event.preventDefault()
    if (active === 5) { await verifyMaintenanceReceipt(key); return }
    if (blocked) return
    const fields = new FormData(event.currentTarget)
    setError('')
    try {
      if (active === 1) {
        setChecking(true)
        const found = selected ? await api.get('/vehicles/' + encodeURIComponent(selected)).then(r => r.data) : await lookupPlate(id)
        const { data } = await api.get('/vehicles/public/' + found.public_id)
        if (data.contractAddress?.toLowerCase() !== import.meta.env.VITE_CONTRACT_ADDRESS?.toLowerCase()) throw new Error('Ce passeport appartient à un registre historique.')
        const snapshot = await checkVehicle(user.address, data.vehicleId)
        setVehicle({ ...snapshot, public_id: found.public_id }); setStep(2)
      } else if (active === 2) {
        const type = work.maintenanceType === '' ? -1 : Number(work.maintenanceType)
        validateWork(work.mileage.trim(), type, work.description, vehicle.lastMileage)
        setStep(3)
      } else if (active === 3) {
        if (!proof) throw new Error('Sélectionnez un justificatif PDF, JPEG ou PNG.')
        await uploadProof(key, user.address, vehicle, { ...work, mileage: work.mileage.trim(),
          maintenanceType: Number(work.maintenanceType), description: work.description.trim() }, proof)
      } else if (active === 4) {
        await submitMaintenance(key, fields.get('reviewMileage').trim())
      }
    } catch (cause) { setError(cause.message) }
    finally { setChecking(false) }
  }

  function restart() {
    clearSubmission(key)
    setVehicle(null); setId(''); setWork(emptyWork); setProof(null); setError(''); setStep(1)
  }
  function changeProof() {
    setVehicle({ public_id: job.public_id, vehicleId: job.vehicleId, lastMileage: job.lastMileage, recordCount: job.recordCount })
    setId('')
    setWork({ mileage: job.mileage, maintenanceType: String(job.maintenanceType), description: job.description })
    setProof(null); setError(''); setStep(3)
    clearSubmission(key)
  }
  const outcome = job !== initialJob && job?.outcome ? job.outcome : 'checking'
  const confirmed = outcome === 'confirmed' && job.logIndex != null
  const [title, description] = receiptMessages[outcome]
  const replacement = job?.submittedHash && job.submittedHash !== job.transactionHash
  const restored = initialHash && initialHash === (job?.submittedHash ?? job?.transactionHash)
  const captions = ['Vérifier le passeport', 'Continuer', 'Transmettre le justificatif', 'Signer avec MetaMask', 'Vérifier le reçu']
  return <div className="am-page">
    <Link to="/garage" className="gd-back"><ArrowLeft size={16} />Tableau de bord</Link>
    <header className="am-header"><h1>Ajouter une intervention</h1><p>Renseignez l’entretien et son justificatif pour l’inscrire dans le passeport du véhicule.</p></header>
    <ol className="am-steps" aria-label="Progression de l’intervention">{steps.map((label, index) => <li key={label}
      className={index + 1 < active ? 'complete' : ''} aria-current={index + 1 === active ? 'step' : undefined}>
      <span>{index + 1 < active ? <Check size={15} aria-hidden="true" /> : index + 1}</span>{label}
    </li>)}</ol>
    <GarageFeedback authorization={authorization} error={accessError} />
    {authorization === 'checking' && <p className="am-access" role="status">Vérification de l’autorisation du garage…</p>}
    {['unknown', 'denied', 'disabled'].includes(authorization) &&
      <button className="gd-button am-access" type="button" onClick={refresh}><RefreshCw size={16} />Revérifier l’autorisation</button>}
    <div className="am-grid"><section className="am-card">
      <h2>{['Vérifier le passeport', 'Détails de l’intervention', 'Justificatif de l’entretien', 'Valider l’intervention', 'Suivi de l’intervention'][active - 1]}</h2>
      <form onSubmit={next} noValidate>
        <fieldset disabled={blocked}>
          {active === 1 && selected && <p>Véhicule sélectionné <code>{selected}</code></p>}
          {active === 1 && !selected && <label>Matricule du véhicule
            <input name="registrationNumber" required value={id} onChange={event => { setId(event.target.value); setVehicle(null); setProof(null); setError('') }} maxLength={64} placeholder="Exemple : 230TUN2384" spellCheck={false} />
            <small>Les espaces et les tirets sont acceptés.</small></label>}
          {active === 2 && <>
            <div className="am-pair"><label>Kilométrage actuel (km)<input inputMode="numeric" name="mileage" maxLength={78} value={work.mileage}
              onChange={e => editWork('mileage', e.target.value)} /></label>
              <label>Type d’intervention<select name="maintenanceType" value={work.maintenanceType} onChange={e => editWork('maintenanceType', e.target.value)}>
                <option value="">Choisir un type</option>{maintenanceTypes.map((label, i) => <option key={label} value={i}>{label}</option>)}</select></label></div>
            <label>Description de l’intervention<textarea name="description" rows={4} maxLength={1000} value={work.description}
              onChange={e => editWork('description', e.target.value)} placeholder="Travaux réalisés et pièces remplacées…" /></label>
          </>}
          {active === 3 && <>
            <label className="am-upload"><Upload size={25} /><strong>Choisir un justificatif</strong><small>PDF, JPEG ou PNG · 5 Mio maximum</small>
              <input name="file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={e => void chooseFile(e.target.files[0])} /></label>
            {proof && <figure className="am-preview">
              {proof.file.type.startsWith('image/') ? <img src={proof.url} alt="Aperçu du justificatif sélectionné" />
                : <object data={proof.url} type="application/pdf" aria-label="Aperçu du PDF"><FileText size={30} /></object>}
              <figcaption><FileText size={16} /><span>{proof.file.name} · {Math.ceil(proof.file.size / 1024)} Kio</span>
                <a href={proof.url} target="_blank" rel="noopener noreferrer">Ouvrir l’aperçu</a></figcaption>
            </figure>}
          </>}
          {active === 4 && <>
            <dl className="am-review"><dt>Intervention</dt><dd>{maintenanceTypes[job.maintenanceType]}</dd>
              <dt>Description</dt><dd>{job.description}</dd><dt>Justificatif transmis</dt><dd>{job.filename}</dd>
              <dt>Empreinte SHA-256</dt><dd><code>{job.documentHash}</code></dd></dl>
            <label>Kilométrage à inscrire (km)<input name="reviewMileage" inputMode="numeric" maxLength={78} defaultValue={job.mileage} /></label>
          </>}
          {active === 5 && <>
            <div className={'am-chain ' + (confirmed ? 'confirmed' : '')}>
              {confirmed ? <CheckCircle2 size={22} /> : <Wallet size={22} />}
              <div role="status">{restored && <p>Suivi d’une tentative précédente</p>}
                <h3>{confirmed && replacement ? 'Intervention enregistrée sous un autre hash' : title}</h3>
                <p>{confirmed && replacement ? 'Le reçu de succès et l’événement MaintenanceAdded correspondent au second hash ci-dessous.' : description}</p>
                <p>Hash soumis à MetaMask</p><code>{job.submittedHash ?? job.transactionHash}</code>
                {replacement && <><p>Hash vérifié sur Hardhat Local</p><code>{job.transactionHash}</code></>}
                {job.blockNumber != null && <p>Bloc {job.blockNumber}</p>}</div>
            </div>
          </>}
        </fieldset>
        {(error || (active >= 3 && actionError)) && <p className="am-error" role="alert"><CircleAlert size={17} />{error || actionError}</p>}
        {(checking || readingFile || busy) && <p className="am-wait" role="status"><LoaderCircle size={16} className="gd-spin" />{busy || (readingFile ? 'Vérification du fichier…' : 'Lecture du registre…')}</p>}
        {!confirmed && <div className="am-actions">
          {active > 1 && active < 4 && <button type="button" className="gd-button" disabled={blocked} onClick={() => { setError(''); setStep(step - 1) }}><ArrowLeft size={15} />Retour</button>}
          {active === 4 && <button type="button" className="gd-button" disabled={blocked} onClick={changeProof}><ArrowLeft size={15} />Changer de justificatif</button>}
          {active === 5 && ['failed', 'superseded', 'mismatch', 'missing'].includes(outcome) &&
            <button type="button" className="gd-button" disabled={blocked} onClick={() => prepareMaintenanceRetry(key)}>Revenir à la signature</button>}
          <button type="submit" className="gd-button gd-primary" disabled={active === 5 ? Boolean(busy) : blocked}>{captions[active - 1]} {active === 4 ? <Wallet size={16} /> : <ArrowRight size={16} />}</button>
        </div>}
      </form>
      {confirmed && <><button className="gd-button" type="button" onClick={() => verifyMaintenanceReceipt(key)}><RefreshCw size={15} />Revérifier le reçu</button>
        <IndexStatus job={job} refresh={refresh} /><button className="am-new" type="button" onClick={restart}>Saisir une autre intervention</button></>}
    </section><VehicleSummary vehicle={job || vehicle} job={job} /></div>
  </div>
}
