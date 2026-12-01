import { transactionLabels } from '../../utils/transactionStatus.js'
import { getAddress, isAddress, isHexString, ZeroAddress } from 'ethers'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CarFront, Check, CircleAlert, FileCheck2, Fingerprint, LoaderCircle, Plus, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import api from '../../services/api.js'
import { registrationState, startAnotherVehicle, submitVehicle, subscribeRegistration } from '../../services/vehicleRegistration.js'
import { normalizeRegistrationNumber } from '../../../../shared/registrationNumber.mjs'
import './VehicleRegistrationPage.css'

const vin = /\b(?=[A-HJ-NPR-Z\d]{0,16}\d)[A-HJ-NPR-Z\d]{17}\b/i
function validate(data, maxYear) {
  const errors = {}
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
          <dt>Statut</dt><dd>{transactionLabels[record.stage] ?? (record.saved ? 'Passeport confirmé' : 'Vérification en attente')}</dd></>}
        <dt>Hash de transaction</dt>
        <dd>{record?.transactionHash ? <code>{record.transactionHash}</code> : 'Disponible après l’envoi sur Ethereum'}</dd>
      </dl>
    </div>
  </aside>
}

export default function VehicleRegistrationPage() {
  const { user } = useAuth()
  const key = `autotrust.vehicle.${user.chainId}.${import.meta.env.VITE_CONTRACT_ADDRESS}.${user.address}`
  const { record, step, error, walletIssue } = useSyncExternalStore(subscribeRegistration, () => registrationState(key))
  const form = useRef(null)
  const [errors, setErrors] = useState({})
  const [ownerWallet, setOwnerWallet] = useState(record?.ownerWallet ?? '')
  const [lookup, setLookup] = useState(null)
  const [lookupAttempt, setLookupAttempt] = useState(0)
  const [contactDraft, setContactDraft] = useState(() => record?.owner?.name ? record.owner : null)
  const maxYear = new Date().getUTCFullYear() + 1
  const locked = Boolean(step || record?.reservationId || record?.transactionHash || record?.saved)
  const typedWallet = ownerWallet.trim()
  const normalizedWallet = isAddress(typedWallet) ? getAddress(typedWallet) : null
  const address = normalizedWallet === ZeroAddress ? null : normalizedWallet
  const currentLookup = lookup?.address === address ? lookup : null
  const savedOwner = currentLookup?.owner
  const contact = savedOwner ?? (contactDraft?.wallet === address ? contactDraft : null) ?? {}
  const postal = [savedOwner?.street, [savedOwner?.postalCode, savedOwner?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const reservationId = record?.reservationId

  useEffect(() => {
    if (!address) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/admin/owners/' + address, { signal: controller.signal })
        if (!controller.signal.aborted) setLookup({ address, owner: data.owner })
      } catch (error) {
        if (!controller.signal.aborted) setLookup({ address, error: error.message })
      }
    }, 220)
    return () => { clearTimeout(timer); controller.abort() }
  }, [address, lookupAttempt, reservationId])

  function submit(event) {
    event.preventDefault()
    if (step || user.role !== 'ADMIN') return
    let method = 'wallet'
    if (walletIssue && !walletIssue.settingsRequested) method = 'configure-wallet'
    if (record?.reservationId || record?.transactionHash) {
      void submitVehicle(key, user.address, record, method)
      return
    }
    const fields = new FormData(event.currentTarget)
    const metadata = {
      registrationNumber: fields.get('registrationNumber').trim(),
      brand: fields.get('brand').trim(), model: fields.get('model').trim(),
      year: Number(fields.get('year')), additionalInfo: fields.get('additionalInfo').trim() || null,
    }
    const owner = { wallet: address ?? typedWallet, verified: fields.has('verified') }
    if (!savedOwner && currentLookup && !currentLookup.error) {
      owner.name = (contact.name ?? '').trim()
      owner.email = (contact.email ?? '').trim()
      owner.phone = (contact.phone ?? '').trim()
    }
    metadata.owner = owner
    const problems = validate(metadata, maxYear)
    if (isHexString(owner.wallet, 32)) {
      problems.ownerWallet = 'Cette valeur contient 64 caractères après 0x. Copiez l’adresse publique du compte propriétaire, qui en contient 40.'
    } else if (!address) {
      problems.ownerWallet = 'Copiez une adresse Ethereum valide depuis le portefeuille du propriétaire.'
    } else if (!currentLookup || currentLookup.error) {
      problems.ownerWallet = currentLookup?.error || 'Attendez la vérification du portefeuille.'
    } else if (!savedOwner) {
      if (!owner.name) problems.ownerName = 'Indiquez le nom du titulaire.'
      if ((!owner.email && !owner.phone) || !form.current.elements.ownerEmail.validity.valid) {
        problems.ownerEmail = 'Indiquez un email valide ou un téléphone.'
      }
    }
    if (!owner.verified) problems.verified='Vérifiez le titre de propriété avant de poursuivre.'
    setErrors(problems)
    const first = Object.keys(problems)[0]
    if (first) { form.current.elements.namedItem(first).focus(); return }
    void submitVehicle(key, user.address, metadata, method)
  }

  function field(name, defaultValue = record?.[name] ?? '', hint) {
    return {
      name, defaultValue, 'aria-invalid': Boolean(errors[name]),
      'aria-describedby': errors[name] ? `vr-error-${name}` : hint,
      onChange: () => { if (errors[name]) setErrors(previous => ({ ...previous, [name]: '' })) },
    }
  }
  function message(name) {
    return errors[name] && <small id={'vr-error-' + name} className="vr-field-error">{errors[name]}</small>
  }
  function contactField(name, inputName) {
    return {
      name: inputName,
      value: contact[name] ?? '',
      readOnly: Boolean(savedOwner),
      'aria-invalid': Boolean(errors[inputName]),
      'aria-describedby': errors[inputName] ? 'vr-error-' + inputName : undefined,
      onChange: event => {
        const value = event.target.value
        setContactDraft(previous => ({ ...(previous?.wallet === address ? previous : {}), wallet: address, [name]: value }))
        if (errors[inputName]) setErrors(previous => ({ ...previous, [inputName]: '' }))
      },
    }
  }
  function retryLookup() {
    setLookup(null)
    setLookupAttempt(value => value + 1)
  }
  function newVehicle() {
    startAnotherVehicle(key)
    setErrors({})
    if (!record?.saved) {
      setOwnerWallet('')
      setContactDraft(null)
    }
    retryLookup()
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
            <label>Matricule<input {...field('registrationNumber')} required maxLength={64} placeholder="Exemple : 230TUN2384" />{message('registrationNumber')}</label>
            <label>Marque<input {...field('brand')} required maxLength={160} />{message('brand')}</label>
            <label>Modèle<input {...field('model')} required maxLength={160} />{message('model')}</label>
            <label>Année de fabrication<input {...field('year')} type="number" inputMode="numeric" required min="1886" max={maxYear} step="1" />{message('year')}</label>
            <label className="vr-owner-wallet">Adresse publique du propriétaire
              <input name="ownerWallet" value={ownerWallet} required placeholder="0x…" spellCheck={false} autoComplete="off"
                aria-invalid={Boolean(errors.ownerWallet)} aria-describedby={errors.ownerWallet ? 'vr-error-ownerWallet' : 'vr-owner-hint'}
                onChange={event => {
                  setOwnerWallet(event.target.value)
                  setErrors(previous => ({ ...previous, ownerWallet: '', ownerName: '', ownerEmail: '' }))
                }} />
              <small id="vr-owner-hint">Copiez l’adresse du compte propriétaire dans son portefeuille (0x suivi de 40 caractères hexadécimaux).</small>
              {message('ownerWallet')}
            </label>
            {address && !currentLookup && <p className="vr-owner-status" role="status">Recherche du propriétaire…</p>}
            {currentLookup?.error && <div className="vr-owner-status vr-owner-failure" role="alert">
              <span>{currentLookup.error}</span><button className="ad-btn" type="button" onClick={retryLookup}>Réessayer</button>
            </div>}
            {currentLookup && !currentLookup.error && <div className="vr-owner-contact">
              <p className="vr-owner-status" role="status">{savedOwner ? <><Check size={17} aria-hidden="true" /> Propriétaire existant · coordonnées en lecture seule</> : 'Nouveau propriétaire'}</p>
              <label>Nom du propriétaire<input {...contactField('name', 'ownerName')} required maxLength={160} />{message('ownerName')}</label>
              <label>Email du propriétaire<input type="email" {...contactField('email', 'ownerEmail')} maxLength={254} />{message('ownerEmail')}</label>
              <label>Téléphone avec indicatif<input type="tel" {...contactField('phone', 'ownerPhone')} maxLength={40} /></label>
              {postal && <label>Adresse postale<input value={postal} readOnly /></label>}
            </div>}
            <label className="vr-proof"><input type="checkbox" name="verified" defaultChecked={record?.owner?.verified === true} />
              <span>J’ai vérifié le document officiel de propriété.{message('verified')}</span>
            </label>
            <label className="vr-notes"><span>Informations complémentaires <small>(facultatif)</small></span>
              <textarea {...field('additionalInfo', record?.additionalInfo ?? '', 'vr-info-hint')} rows={3} maxLength={1000} placeholder="Finition, motorisation, type de carrosserie…" />
              <small id="vr-info-hint">Cette fiche est publique. Excluez le VIN, l’immatriculation et les coordonnées du propriétaire.</small>
              {message('additionalInfo')}
            </label>
          </fieldset>
          {error && <p className="vr-notice vr-error" role="alert"><CircleAlert size={18} /><span>
            {record?.confirmed && 'Transaction confirmée. La fiche reste à synchroniser. '}{error}
          </span></p>}
          {walletIssue && <section className="vr-terminal" aria-label="Réseau de MetaMask">
            <p>{walletIssue.settingsRequested
              ? <>Dans MetaMask, ouvrez les paramètres du réseau Hardhat Local et sélectionnez <code>{import.meta.env.VITE_RPC_URL}</code> comme URL RPC par défaut. Revenez ensuite vérifier le réseau.</>
              : <>Le compte administrateur est ouvert. Cliquez sur « Configurer le réseau dans MetaMask » pour lui proposer le RPC d’AutoTrust et reprendre l’inscription.</>}</p>
            <details><summary>Comparer les empreintes du bloc {walletIssue.blockNumber}</summary>
              <p>Empreinte attendue par AutoTrust · <code>{walletIssue.expectedHash}</code></p>
              <p>Empreinte renvoyée par MetaMask · <code>{walletIssue.observedHash || 'Bloc indisponible'}</code></p>
            </details>
          </section>}
          {step && <p className="vr-notice" role="status"><LoaderCircle className="ad-spin" size={17} />{step}</p>}
          {record?.saved && <p className="vr-notice vr-success" role="status"><Check size={18} />Véhicule enregistré. Le titulaire peut se connecter à son espace avec le portefeuille renseigné.</p>}
          <div className="vr-submit">
            {record?.saved ? <button className="ad-btn ad-primary" type="button" onClick={newVehicle}><Plus size={17} />Enregistrer un autre véhicule</button>
              : <button className="ad-btn ad-primary" type="submit" disabled={Boolean(step)}>
                {record?.confirmed ? <FileCheck2 size={17} /> : <Wallet size={17} />}
                {step ? 'Enregistrement en cours…' : record?.confirmed ? 'Synchroniser la fiche' : record?.transactionHash ? 'Vérifier la confirmation' :
                  walletIssue ? (walletIssue.settingsRequested ? 'Revérifier le réseau' : 'Configurer le réseau dans MetaMask') : 'Enregistrer sur la blockchain'}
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
