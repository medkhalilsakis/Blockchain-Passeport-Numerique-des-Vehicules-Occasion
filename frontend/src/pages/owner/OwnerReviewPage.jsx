import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ownershipTypes, maintenanceDecisionTypes } from '../../../../shared/ownerTypedData.mjs'
import { TypedDataEncoder, sha256, toUtf8Bytes, ZeroHash } from 'ethers'
import { CarFront, FileDown } from 'lucide-react'
import api from '../../services/api.js'
import {
  assertWalletBlock,
  connectWallet,
  getWalletAddress,
  getWalletChainId,
  sameWalletAddress,
  walletError,
} from '../../services/walletService.js'
import { maintenanceTypes } from '../../utils/maintenanceTypes.js'
const message = (error) => error.isAxiosError ? error.message : walletError(error).message

function Review({ requestId }) {
  const endpoint = '/owner/requests/' + encodeURIComponent(requestId)
  const [review, setReview] = useState(null)
  const [processing, setProcessing] = useState(null)
  const [reason, setReason] = useState('')
  const [disputing, setDisputing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(false),
    lock = useRef(false)
  const access = useCallback(
    async (signal) => {
      try {
        const { data } = await api.get(endpoint, { signal })
        if (alive.current && !signal?.aborted) {
          if (data.processing) setProcessing(data.processing)
          else setReview(data)
          setError('')
        }
      } catch (e) {
        if (alive.current && !signal?.aborted) setError(message(e))
      }
    },
    [endpoint],
  )
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) void access(controller.signal)
    })
    return () => {
      alive.current = false
      controller.abort()
    }
  }, [access])
  useEffect(() => {
    if (processing?.status !== 'pending') return
    let stopped = false,
      timer
    async function poll() {
      try {
        const { data } = await api.get(endpoint + '/status')
        if (!stopped) {
          setProcessing(data)
          setError('')
        }
        if (data.status !== 'pending') return
      } catch (e) {
        if (!stopped) setError(message(e))
      }
      if (!stopped) timer = setTimeout(poll, 5000)
    }
    timer = setTimeout(poll, 2500)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [endpoint, processing?.status])
  async function run(action) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      if (alive.current) setError(message(e))
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  async function wallet() {
    const session = await connectWallet()
    if (!sameWalletAddress(session.address, review.ownerWallet))
      throw new Error('Sélectionnez le portefeuille du propriétaire enregistré.')
    if ((await getWalletChainId()) !== review.chainId) throw new Error('Réseau du portefeuille incorrect.')
    await assertWalletBlock(session.provider, review.blockNumber, review.blockHash, review.contractAddress)
    return session
  }
  async function download() {
    const { data } = await api.get(
      endpoint + '/document',
      { responseType: 'blob' },
    )
    if (sha256(new Uint8Array(await data.arrayBuffer())) !== review.detailsHash)
      throw new Error('Empreinte du fichier différente de la déclaration.')
    const link = document.createElement('a'),
      url = URL.createObjectURL(data)
    link.href = url
    link.download =
      'justificatif.' +
      ({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[data.type] ?? 'bin')
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function decide(decision) {
    const { address: ownerWallet, signer } = await wallet()
    const payload = {
      decision,
      ...(decision === 2 && { reason: reason.trim() }),
    }
    const { data } = await api.post(endpoint + '/typed-data', payload)
    const { domain, types, value } = data
    const expectedHash = decision === 1 ? ZeroHash : sha256(toUtf8Bytes(payload.reason))
    const expectedTypes = ownership ? ownershipTypes : maintenanceDecisionTypes
    const deadline = Number(value.deadline)
    if (
      !Number.isSafeInteger(deadline) || deadline < Date.now()/1000 || deadline >= review.expiresAt ||
      TypedDataEncoder.from(types).encodeType(Object.keys(expectedTypes)[0]) !==
        TypedDataEncoder.from(expectedTypes).encodeType(Object.keys(expectedTypes)[0]) ||
      domain.name !== 'AutoTrust' ||
      domain.version !== '1' ||
      domain.chainId !== review.chainId ||
      !sameWalletAddress(domain.verifyingContract, import.meta.env.VITE_CONTRACT_ADDRESS) ||
      (ownership ? (Object.keys(types).join() !== 'OwnershipAcceptance' || value.proposedOwner !== ownerWallet || value.vehicleId !== review.vehicleId || value.nonce !== review.nonce) :
      (Object.keys(types).join() !== 'MaintenanceDecision' || value.decision !== decision || value.reasonHash !== expectedHash || ['vehicleId', 'recordIndex', 'mileage', 'garage', 'maintenanceType', 'detailsHash', 'nonce'].some(
        (k) => value[k] !== review[k],
      )))
    ) {
      throw new Error('Le message à signer diffère de la déclaration affichée.')
    }
    const signature = await signer.signTypedData(domain, expectedTypes, value)
    if (
      !sameWalletAddress(await getWalletAddress(), ownerWallet) ||
      (await getWalletChainId()) !== domain.chainId
    )
      throw new Error('Le portefeuille ou le réseau a changé. Reconnectez-vous.')
    const result = await api.post(endpoint + '/submit', { signature })
    if (alive.current) setProcessing(result.data)
  }
  const ownership = review?.kind === 'ownership' || processing?.kind === 'ownership'
  return (
      <article className="owner-card owner-review-card">
        <h1>{ownership ? 'Association du véhicule' : 'Validation d’une intervention'}</h1>
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button disabled={busy} onClick={() => run(access)}>
              Actualiser la demande
            </button>
          </div>
        )}
        {!review && !processing && !error && <p role="status">Lecture de la déclaration sur Ethereum…</p>}
        {review && (
          <>
            <h2>
              <CarFront /> {review.brand} {review.model}
            </h2>
            <dl>
              {[
                ['Matricule', review.registrationNumber],
                ...(ownership ? [['Portefeuille proposé', review.ownerWallet]] : [
                ['Garage déclarant', review.garageName || review.garage],
                ['Adresse du garage', review.garage],
                ['Kilométrage déclaré', BigInt(review.mileage).toLocaleString('fr-FR') + ' km'],
                ['Intervention', maintenanceTypes[review.maintenanceType]],
                ['Date de déclaration', new Date(review.timestamp * 1000).toLocaleString('fr-FR')],
                ['Description', review.description],
                ['Empreinte SHA-256', review.detailsHash]]),
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value || 'Non renseigné'}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {review && !processing && (
          <>
            <p>{ownership ? 'Vérifiez le véhicule et votre portefeuille avant d’accepter la propriété.' : 'Examinez la déclaration avant de signer.'} AutoTrust paie les frais de transaction.</p>
            {review.hasDocument ? (
              <button disabled={busy} onClick={() => run(download)}>
                <FileDown />
                Consulter le justificatif
              </button>
            ) : (
              !ownership && <p>Justificatif indisponible.</p>
            )}
            <p>Décision possible jusqu’au {new Date(review.expiresAt * 1000).toLocaleString('fr-FR')}.</p>
            {disputing && (
              <label>
                Motif de contestation
                <textarea maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
            )}
            <div className="owner-actions">
              <button type="button" disabled={busy} onClick={() => run(() => decide(1))}>
                {ownership ? 'Accepter la propriété du véhicule' : 'Confirmer l’intervention'}
              </button>
              {!ownership && <button
                type="button"
                disabled={busy || (disputing && !reason.trim())}
                onClick={() => (disputing ? run(() => decide(2)) : setDisputing(true))}
              >
                {disputing ? 'Signer la contestation' : 'Contester l’intervention'}
              </button>}
            </div>
          </>
        )}
        {busy && <p role="status">Demande en cours…</p>}
        {processing && (
          <section aria-live="polite">
            <h2>
              {processing.status === 'confirmed'
                ? 'Transaction confirmée'
                : processing.status === 'failed'
                  ? 'Transaction rejetée'
                  : 'Signature acceptée · transaction en attente'}
            </h2>
            {processing.status === 'failed' && (
              <p>Consultez <Link to="/owner">vos véhicules</Link> pour signer à nouveau si la demande est encore ouverte.</p>
            )}
            {processing.status === 'confirmed' && (
              <p>
                {ownership ? 'Propriété acceptée' : processing.decision === 1 ? 'Confirmée par le propriétaire' : 'Contestée par le propriétaire'}
              </p>
            )}
            <code>{processing.transactionHash}</code>
          </section>
        )}
      </article>
  )
}
export default function OwnerReviewPage() {
  const { requestId } = useParams()
  return <Review key={requestId} requestId={requestId} />
}
