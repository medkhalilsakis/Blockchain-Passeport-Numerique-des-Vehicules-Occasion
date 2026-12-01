import { useEffect, useState } from 'react'
import { getAddress, isAddress, ZeroAddress } from 'ethers'
import api from '../../services/api.js'

function Identity({ address }) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!address) return
    const controller = new AbortController()
    api.get('/admin/owners/' + address, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult(data)
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error.message })
    })
    return () => controller.abort()
  }, [address, attempt])
  const ready = !!result && !result.error
  const profile = result?.profile
  return <>
    <p role="status">{result?.error || (profile ? 'Fiche existante · coordonnées en lecture seule.' : ready ? 'Nouveau propriétaire · renseignez ses coordonnées.' : address ? 'Recherche du propriétaire…' : 'Saisissez une adresse de portefeuille valide.')}</p>
    {result?.error && <button type="button" onClick={() => { setResult(null); setAttempt(n => n + 1) }}>Réessayer la recherche</button>}
    <div className="vr-identity-names" key={profile ? 'stored' : 'new'}>
      <label>Prénom<input name="firstName" required maxLength={100} disabled={!ready} readOnly={!!profile} defaultValue={profile?.firstName || ''} /></label>
      <label>Nom<input name="lastName" required maxLength={100} disabled={!ready} readOnly={!!profile} defaultValue={profile?.lastName || ''} /></label>
    </div>
  </>
}

export default function OwnerFields({ initialAddress, error }) {
  const [value, setValue] = useState(initialAddress)
  const trimmed = value.trim()
  const address = isAddress(trimmed) && trimmed !== ZeroAddress ? getAddress(trimmed) : ''
  return <section className="vr-identity">
    <h3>Propriétaire</h3>
    <label>Adresse Ethereum du propriétaire<input name="owner" value={value} onChange={e => setValue(e.target.value)} required spellCheck={false} placeholder="0x…" /></label>
    {error}
    <Identity key={address} address={address} />
  </section>
}
