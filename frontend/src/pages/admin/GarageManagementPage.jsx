import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useMatch, useNavigate } from 'react-router'
import { getAddress, isHexString, ZeroAddress } from 'ethers'
import { Ban, Check, CircleAlert, LoaderCircle, Plus, RefreshCw, ShieldCheck, Store, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import api, { getToken } from '../../services/api.js'
import { authorizeGarage, isAuthorizedGarage, revokeGarage } from '../../services/contractService.js'
import { getGarageReceipts, subscribeGarageReceipts, synchronizeGarage, updateGarageReceipt } from '../../services/garageSync.js'
import './GarageManagementPage.css'

const listPath = '/admin/garages'
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' })
const statuses = { authorized: 'Autorisé', unauthorized: 'Non autorisé', unknown: 'Lecture indisponible', failed: 'Erreur de synchronisation', syncing: 'Synchronisation…' }

function GarageDialog({ action, progress, error, onClose, onSubmit, onForget }) {
  const ref = useRef(null)
  const adding = action.kind === 'add'
  const granting = adding || action.kind === 'authorize'
  const retry = action.kind === 'retry'
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    onSubmit(retry ? action.receipt : { ...action, ...fields }, retry)
  }

  return <dialog ref={ref} className="gm-dialog" aria-labelledby="gm-dialog-title"
    onCancel={event => { event.preventDefault(); if (!progress) onClose() }}>
    <div className="gm-dialog-top">
      <span className={'gm-icon' + (action.kind === 'revoke' ? ' danger' : '')}>{granting ? <ShieldCheck /> : retry ? <RefreshCw /> : <Ban />}</span>
      <button className="gm-close" type="button" disabled={Boolean(progress)} onClick={onClose} aria-label="Fermer"><X size={20} /></button>
    </div>
    <h2 id="gm-dialog-title">{adding ? 'Ajouter un garage' : granting ? 'Autoriser ce garage ?' : retry ? 'Reprendre la synchronisation' : 'Désactiver ce garage ?'}</h2>
    <p>{granting ? 'Autorisez le portefeuille du garage à enregistrer des interventions dans VehicleRegistry.'
      : retry ? 'Cette transaction a été confirmée. Son reçu permet de mettre à jour la fiche dans AutoTrust.'
      : 'Après confirmation sur Ethereum, ce garage perdra le droit d’enregistrer de nouvelles interventions.'}</p>
    <form onSubmit={submit}>
      <fieldset disabled={Boolean(progress)}>
        {adding ? <>
          <label>Nom du garage<input name="name" required maxLength={160} autoComplete="organization" /></label>
          <label>Adresse Ethereum<input name="walletAddress" required spellCheck={false} autoCapitalize="none" placeholder="0x…" /></label>
          <details><summary>Utiliser une transaction déjà confirmée</summary>
            <label>Hash de la transaction d’autorisation<input name="transactionHash" spellCheck={false} placeholder="0x…" /></label>
          </details>
        </> : <div className="gm-identity">
          <strong>{action.name || action.receipt?.name || 'Portefeuille du garage'}</strong>
          <code>{action.walletAddress || action.receipt.walletAddress}</code>
          {retry && <><span>Transaction confirmée</span><code>{action.receipt.transactionHash}</code></>}
        </div>}
        {error && <p className="gm-message error" role="alert"><CircleAlert size={17} />{error}</p>}
        <div className="gm-dialog-actions">
          <button type="button" className="ad-btn" onClick={onClose}>Annuler</button>
          <button type="submit" className={'ad-btn ' + (granting || retry ? 'ad-primary' : 'gm-danger-btn')}>
            {progress ? <LoaderCircle className="ad-spin" size={16} /> : granting ? <ShieldCheck size={16} /> : retry ? <RefreshCw size={16} /> : <Ban size={16} />}
            {progress ? 'En cours…' : granting ? 'Autoriser le garage' : retry ? 'Synchroniser' : 'Confirmer la désactivation'}
          </button>
        </div>
        {retry && <button className="gm-forget" type="button" onClick={onForget}>Retirer ce rappel de cet onglet</button>}
      </fieldset>
      {progress && <p className="gm-progress" role="status">{progress}</p>}
    </form>
  </dialog>
}

function GarageRow({ garage, receipt, syncing, disabled, onAction }) {
  const date = garage.createdAt ? new Date(garage.createdAt) : null
  const state = receipt ? (syncing ? 'syncing' : 'failed') : garage.status
  return <tr>
    <td data-label="Nom"><span className="gm-name"><span className="gm-avatar"><Store size={16} /></span>{garage.name || receipt?.name || 'Fiche à compléter'}</span></td>
    <td data-label="Adresse Ethereum"><code>{garage.walletAddress}</code></td>
    <td data-label="Statut Ethereum"><span className={'gm-status ' + state}><i />{statuses[state] ?? 'Non renseigné'}</span></td>
    <td data-label="Date d’ajout">{date && Number.isFinite(+date) ? <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time> : 'Non renseignée'}</td>
    <td data-label="Actions">{receipt
      ? <button className="gm-row-action" type="button" disabled={disabled} onClick={() => onAction({ kind: 'retry', receipt })}><RefreshCw size={14} />Reprendre</button>
      : garage.status === 'authorized'
        ? <button className="gm-row-action" type="button" disabled={disabled} onClick={() => onAction({ kind: 'revoke', ...garage })}><Ban size={14} />Désactiver</button>
        : garage.status === 'unauthorized'
          ? <button className="gm-row-action" type="button" disabled={disabled} onClick={() => onAction({ kind: 'authorize', ...garage })}><ShieldCheck size={14} />Autoriser</button>
          : <span aria-label="Aucune action disponible">—</span>}</td>
  </tr>
}

export default function GarageManagementPage() {
  const { user } = useAuth()
  const scope = `autotrust.garages.${user.chainId}.${import.meta.env.VITE_CONTRACT_ADDRESS}.${user.address}`
  const receipts = useSyncExternalStore(subscribeGarageReceipts, () => getGarageReceipts(scope))
  const adding = useMatch(listPath + '/nouveau')
  const navigate = useNavigate()
  const [selection, setSelection] = useState(null)
  const action = adding ? { kind: 'add' } : selection
  const [garages, setGarages] = useState([])
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [listError, setListError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState(null)
  const [progress, setProgress] = useState('')
  const [syncHash, setSyncHash] = useState('')
  const working = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    api.get('/garages', { signal: controller.signal }).then(async ({ data }) => {
      if (!Array.isArray(data)) throw new Error('Liste des garages illisible.')
      const verified = await Promise.all(data.map(async garage => {
        try {
          const granted = await isAuthorizedGarage(garage.walletAddress)
          return { ...garage, status: granted ? 'authorized' : 'unauthorized' }
        } catch {
          return { ...garage, status: 'unknown' }
        }
      }))
      if (!controller.signal.aborted) setGarages(verified)
    }).catch(error => {
      if (!controller.signal.aborted) setListError(error.message)
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [revision])

  function refresh() { setLoading(true); setGarages([]); setListError(''); setRevision(value => value + 1) }
  function close() {
    setSelection(null)
    setFormError('')
    if (adding) navigate(listPath, { replace: true })
  }

  async function submit(input, retry) {
    if (working.current || user.role !== 'ADMIN') return
    working.current = true
    const token = getToken()
    let receipt = retry ? input : null
    setFormError('')
    setNotice(null)
    try {
      let walletAddress
      try { walletAddress = getAddress(input.walletAddress.trim()) }
      catch { throw new Error('Saisissez une adresse Ethereum valide.') }
      if (walletAddress === ZeroAddress) throw new Error('L’adresse nulle ne peut pas appartenir à un garage.')
      const name = input.name?.trim()
      if (input.kind === 'add' && !name) throw new Error('Saisissez le nom du garage.')
      const job = { kind: input.kind, name, walletAddress, transactionHash: input.transactionHash?.trim() }
      if (job.transactionHash && !isHexString(job.transactionHash, 32)) throw new Error('Le hash doit contenir 32 octets hexadécimaux précédés de 0x.')
      if (!job.transactionHash) {
        if (receipts.some(item => item.walletAddress === walletAddress)) throw new Error('Reprenez la synchronisation en attente pour cette adresse.')
        if (job.kind === 'add') {
          const existing = garages.find(item => item.name && item.walletAddress.toLowerCase() === walletAddress.toLowerCase())
          if (existing && await isAuthorizedGarage(walletAddress)) throw new Error('Ce garage est déjà autorisé dans le registre.')
          if (existing && existing.name !== name) throw new Error('Utilisez le nom de la fiche existante pour réautoriser ce garage.')
        }
        setProgress('Validez la demande dans MetaMask. AutoTrust attend ensuite la confirmation sur Ethereum.')
        const changeAuthorization = job.kind === 'revoke' ? revokeGarage : authorizeGarage
        const transaction = await changeAuthorization(walletAddress, user.address, message => {
          if (mounted.current) setProgress(message)
        })
        job.transactionHash = transaction.hash
        receipt = job
        updateGarageReceipt(scope, job, true)
      }
      if (getToken() !== token || !token) throw new Error('Reconnectez le portefeuille administrateur pour synchroniser cette transaction.')
      if (mounted.current) {
        setSyncHash(job.transactionHash)
        setProgress('Vérification du reçu et synchronisation avec AutoTrust…')
      }
      await synchronizeGarage(job)
      if (receipt) updateGarageReceipt(scope, job, false)
      if (mounted.current) {
        close()
        setNotice({ message: job.kind === 'revoke' ? 'Garage désactivé et statut synchronisé.' : 'Garage autorisé et fiche synchronisée.' })
        refresh()
      }
    } catch (error) {
      if (mounted.current) {
        if (receipt) {
          close()
          setNotice({ error: true, message: `Transaction confirmée. Erreur de synchronisation. ${error.message}` })
          refresh()
        } else setFormError(error.message)
      }
    } finally {
      working.current = false
      if (mounted.current) { setProgress(''); setSyncHash('') }
    }
  }

  const rows = new Map(garages.map(garage => [garage.walletAddress.toLowerCase(), { garage }]))
  for (const receipt of receipts) {
    const key = receipt.walletAddress.toLowerCase()
    const garage = rows.get(key)?.garage ?? { walletAddress: receipt.walletAddress, name: receipt.name }
    rows.set(key, { garage, receipt })
  }

  return <div className="gm-page">
    <header className="gm-header">
      <h1>Gestion des garages</h1>
      <p>Gérez les ateliers habilités à inscrire les interventions dans le passeport des véhicules.</p>
      <Link to={listPath + '/nouveau'} className="ad-btn ad-primary" onClick={() => setFormError('')}><Plus size={17} />Ajouter un garage</Link>
    </header>
    {notice && <div role={notice.error ? 'alert' : 'status'} className={'gm-message ' + (notice.error ? 'error' : 'success')}>
      {notice.error ? <CircleAlert size={18} /> : <Check size={18} />}<span>{notice.message}</span>
      <button type="button" aria-label="Fermer la notification" onClick={() => setNotice(null)}><X size={16} /></button>
    </div>}
    <section className="ad-panel gm-panel" aria-labelledby="gm-directory">
      <div className="ad-panel-head"><h2 id="gm-directory">Garages du registre</h2>
        <button className="ad-btn" type="button" onClick={refresh} disabled={loading || Boolean(progress)}>
          <RefreshCw size={15} className={loading ? 'ad-spin' : ''} />Actualiser</button>
      </div>
      {listError && <p role="alert" className="gm-message error"><CircleAlert size={17} />Actualisation impossible. {listError}</p>}
      {loading && <p className="gm-progress" role="status">Chargement des garages…</p>}
      {rows.size > 0 ? <div className="gm-table"><table aria-label="Garages, autorisations et actions">
        <thead><tr><th scope="col">Nom du garage</th><th scope="col">Adresse Ethereum</th><th scope="col">Statut Ethereum</th><th scope="col">Date d’ajout</th><th scope="col">Actions</th></tr></thead>
        <tbody>{Array.from(rows, ([key, row]) => <GarageRow key={key} {...row} syncing={Boolean(syncHash && syncHash === row.receipt?.transactionHash)}
          disabled={Boolean(progress)} onAction={value => { setFormError(''); setSelection(value) }} />)}</tbody>
      </table></div> : !loading && !listError && <div className="gm-empty"><span className="gm-icon"><Store /></span><p>Aucun garage répertorié pour le moment.</p></div>}
    </section>
    {action && <GarageDialog key={action.kind} action={action} progress={progress} error={formError} onClose={close} onSubmit={submit}
      onForget={() => { updateGarageReceipt(scope, action.receipt, false); close(); setNotice(null); refresh() }} />}
  </div>
}
