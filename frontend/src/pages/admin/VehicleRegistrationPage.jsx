import { isAddress, ZeroAddress } from 'ethers'
import { useRef, useState, useSyncExternalStore } from 'react'
import { CarFront, Check, CircleAlert, FileCheck2, Fingerprint, LoaderCircle, Plus, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import { registrationState, startAnotherVehicle, submitVehicle, subscribeRegistration } from '../../services/vehicleRegistration.js'
import { normalizeRegistrationNumber } from '../../../../shared/registrationNumber.mjs'
import OwnerFields from './OwnerFields.jsx'
import './VehicleRegistrationPage.css'

const vin = /\b(?=[A-HJ-NPR-Z\d]{0,16}\d)[A-HJ-NPR-Z\d]{17}\b/i

function validate(data, maxYear) {
  const errors = {}
  if (!isAddress(data.owner) || data.owner === ZeroAddress) errors.owner = 'Indiquez une adresse Ethereum valide et non nulle.'
  try { normalizeRegistrationNumber(data.registrationNumber) } catch (error) { errors.registrationNumber = error.message }
  for (const field of ['brand', 'model']) {
    if (!data[field]) errors[field] = field === 'brand' ? 'Indiquez la marque.' : 'Indiquez le modèle.'
    else if (data[field].length > 160) errors[field] = 'Utilisez 160 caractères au maximum.'
  }
  if (!Number.isInteger(data.year) || data.year < 1886 || data.year > maxYear) {
    errors.year = `Indiquez une année entière entre 1886 et ${maxYear}.`
  }
  if (data.additionalInfo?.length > 1000) errors.additionalInfo = 'Utilisez 1 000 caractères au maximum.'
  for (const field of ['brand', 'model', 'additionalInfo']) {
    if (vin.test(data[field] ?? '')) errors[field] = 'Retirez le numéro VIN de ce champ.'
  }
  return errors
}

function ReferenceCard({ record }) {
  return <aside className="vr-receipt" aria-labelledby="vr-receipt-title">
    <div className="vr-photo" aria-hidden="true" />
    <div className="vr-receipt-body">
      <span className="vr-seal"><Fingerprint size={23} aria-hidden="true" /></span>
      <h2 id="vr-receipt-title">Références du passeport</h2>
      <dl>
        <dt>Matricule</dt><dd>{record?.registrationNumber || 'À renseigner'}</dd>
        {record && <><dt>Véhicule</dt><dd>{record.brand} {record.model} · {record.year}</dd>
          <dt>Statut</dt><dd>{record.saved ? 'Passeport confirmé' : record.confirmed ? 'Transaction confirmée' : 'Enregistrement en attente'}</dd></>}
        <dt>Hash de transaction</dt>
        <dd>{record?.transactionHash ? <code>{record.transactionHash}</code> : 'Disponible après l’envoi sur Ethereum'}</dd>
      </dl>
    </div>
  </aside>
}

export default function VehicleRegistrationPage() {
  const { user } = useAuth()
  const key = `autotrust.vehicle.${user.chainId}.${import.meta.env.VITE_CONTRACT_ADDRESS}.${user.address}`
  const { record, step, error } = useSyncExternalStore(subscribeRegistration, () => registrationState(key))
  const form = useRef(null)
  const [errors, setErrors] = useState({})
  const maxYear = new Date().getUTCFullYear() + 1
  const locked = Boolean(step || record?.reservationId || record?.transactionHash || record?.saved)

  function submit(event) {
    event.preventDefault()
    if (step || user.role !== 'ADMIN') return
    if (record?.reservationId || record?.transactionHash) {
      void submitVehicle(key, user.address, record)
      return
    }
    const fields = new FormData(event.currentTarget)
    const metadata = {
      owner: fields.get('owner').trim(),
      registrationNumber: fields.get('registrationNumber').trim(),
      brand: fields.get('brand').trim(), model: fields.get('model').trim(),
      year: Number(fields.get('year')), additionalInfo: fields.get('additionalInfo').trim() || null,
    }
    const problems = validate(metadata, maxYear)
    const ownerProfile = { address: metadata.owner, firstName: fields.get('firstName')?.trim(), lastName: fields.get('lastName')?.trim() }
    if (!ownerProfile.firstName || !ownerProfile.lastName) problems.owner = 'Vérifiez l’adresse et complétez le prénom et le nom du propriétaire.'
    setErrors(problems)
    const first = Object.keys(problems)[0]
    if (first) { form.current.elements.namedItem(first).focus(); return }
    void submitVehicle(key, user.address, metadata, ownerProfile)
  }

  function field(name) {
    return {
      name, defaultValue: record?.[name] ?? '', 'aria-invalid': Boolean(errors[name]),
      'aria-describedby': errors[name] ? `vr-error-${name}` : name === 'additionalInfo' ? 'vr-info-hint' : undefined,
      onChange: () => { if (errors[name]) setErrors(previous => ({ ...previous, [name]: '' })) },
    }
  }
  function message(name) {
    return errors[name] && <small id={'vr-error-' + name} className="vr-field-error">{errors[name]}</small>
  }
  function newVehicle() {
    startAnotherVehicle(key)
    setErrors({})
  }

  return <div className="vr-page">
    <header className="vr-heading"><h1>Enregistrer un véhicule</h1>
      <p>Créez son passeport numérique et signez son inscription avec votre portefeuille administrateur.</p>
    </header>
    <div className="vr-grid">
      <section className="vr-panel" aria-labelledby="vr-form-title">
        <div className="vr-panel-title"><span className="vr-car-icon"><CarFront size={23} aria-hidden="true" /></span>
          <h2 id="vr-form-title">Fiche du véhicule</h2></div>
        <form ref={form} onSubmit={submit} noValidate key={record?.reservationId || 'entry'}>
          <fieldset disabled={locked}>
            <OwnerFields initialAddress={record?.owner ?? ''} error={message('owner')} />
            <label>Matricule<input {...field('registrationNumber')} required maxLength={64} placeholder="Exemple : 230TUN2384" />{message('registrationNumber')}</label>
            <label>Marque<input {...field('brand')} required maxLength={160} />{message('brand')}</label>
            <label>Modèle<input {...field('model')} required maxLength={160} />{message('model')}</label>
            <label>Année de fabrication<input {...field('year')} type="number" inputMode="numeric" required min="1886" max={maxYear} step="1" />{message('year')}</label>
            <label className="vr-notes"><span>Informations complémentaires <small>(facultatif)</small></span>
              <textarea {...field('additionalInfo')} rows={3} maxLength={1000} placeholder="Finition, motorisation, type de carrosserie…" />
              <small id="vr-info-hint">Cette fiche est publique. Excluez le VIN, l’immatriculation et les coordonnées du propriétaire.</small>
              {message('additionalInfo')}
            </label>
          </fieldset>
          {error && <p className="vr-notice vr-error" role="alert"><CircleAlert size={18} /><span>
            {record?.confirmed && 'Transaction confirmée. La fiche reste à synchroniser. '}{error}
          </span></p>}
          {step && <p className="vr-notice" role="status"><LoaderCircle className="ad-spin" size={17} />{step}</p>}
          {record?.saved && <p className="vr-notice vr-success" role="status"><Check size={18} />Véhicule enregistré. La transaction est confirmée et la fiche est disponible dans AutoTrust.</p>}
          <div className="vr-submit">
            {record?.saved ? <button className="ad-btn ad-primary" type="button" onClick={newVehicle}><Plus size={17} />Enregistrer un autre véhicule</button>
              : <button className="ad-btn ad-primary" type="submit" disabled={Boolean(step)}>
                {record?.confirmed ? <FileCheck2 size={17} /> : <Wallet size={17} />}
                {step ? 'Enregistrement en cours…' : record?.confirmed ? 'Synchroniser la fiche' : record?.transactionHash ? 'Vérifier la confirmation' : 'Enregistrer sur la blockchain'}
              </button>}
            {record?.reservationId && !record.transactionHash && !step &&
              <button className="ad-btn" type="button" onClick={newVehicle}>Saisir un autre véhicule</button>}
            <small><ShieldCheck size={14} aria-hidden="true" />Ethereum conserve une preuve cryptographique de la matricule.</small>
          </div>
        </form>
      </section>
      <ReferenceCard record={record} />
    </div>
  </div>
}
