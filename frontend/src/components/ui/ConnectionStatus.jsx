import { useEffect, useId, useState } from 'react'
import { isAddress, isHexString } from 'ethers'
import { FileCode2, LoaderCircle, Network, RefreshCw, Server } from 'lucide-react'
import api from '../../services/api.js'
import { getReadProvider } from '../../services/contractService.js'
import { HARDHAT_CHAIN_ID } from '../../services/walletService.js'
import './ConnectionStatus.css'

const initial = { backend: null, blockchain: null, contract: null }
const cards = [
  { key: 'backend', label: 'Backend', icon: Server, online: 'Connecté', offline: 'Déconnecté' },
  { key: 'blockchain', label: 'Blockchain', icon: Network, online: 'Connectée', offline: 'Déconnectée' },
  { key: 'contract', label: 'Smart Contract', icon: FileCode2, online: 'Disponible', offline: 'Indisponible' },
]

async function checkBackend(signal, update) {
  try {
    const { data } = await api.get('/health', { signal })
    if (data?.service !== 'AutoTrust' || data.status !== 'ok') {
      throw new Error('La réponse de /health ne confirme pas le fonctionnement du backend AutoTrust.')
    }
    update({ backend: { ok: true } })
  } catch (error) {
    update({ backend: { ok: false, error: error.message } })
  }
}

function rpcMessage(error, fallback) {
  if (error?.code === 'TIMEOUT' || error?.code === 'ETIMEDOUT') return 'Le délai de réponse du nœud Ethereum est dépassé.'
  return fallback
}

async function checkEthereum(signal, update) {
  let provider
  let chainId
  try {
    provider = getReadProvider()
    // Le provider est configuré avec staticNetwork. Interroger le nœud donne son réseau réel.
    const raw = await provider.send('eth_chainId', [])
    if (typeof raw !== 'string' || !/^0x[0-9a-f]+$/i.test(raw)) throw new Error('Chain ID invalide.')
    chainId = BigInt(raw).toString()
  } catch (error) {
    update({
      blockchain: { ok: false, error: rpcMessage(error, 'Impossible de lire le Chain ID. Vérifiez VITE_RPC_URL et le nœud Ethereum.') },
      contract: { ok: false, error: 'Impossible de vérifier le contrat sans réponse du réseau.' },
    })
    return
  }
  if (signal.aborted) return
  if (chainId !== String(HARDHAT_CHAIN_ID)) {
    update({
      blockchain: { ok: false, chainId, error: `AutoTrust attend le réseau Hardhat Local (${HARDHAT_CHAIN_ID}).` },
      contract: { ok: false, error: 'Le nœud ne répond pas sur le réseau du registre.' },
    })
    return
  }
  update({ blockchain: { ok: true, chainId } })

  const address = import.meta.env.VITE_CONTRACT_ADDRESS
  if (!isAddress(address)) {
    update({ contract: { ok: false, error: 'VITE_CONTRACT_ADDRESS est absente ou invalide.' } })
    return
  }
  try {
    const code = await provider.getCode(address)
    if (code === '0x') {
      update({ contract: { ok: false, error: 'Aucun contrat déployé à l’adresse configurée.' } })
    } else if (!isHexString(code, true)) {
      update({ contract: { ok: false, error: 'Le nœud a renvoyé un bytecode invalide.' } })
    } else {
      update({ contract: { ok: true } })
    }
  } catch (error) {
    update({ contract: { ok: false, error: rpcMessage(error, 'Impossible de lire le code du contrat sur Ethereum.') } })
  }
}

export default function ConnectionStatus() {
  const titleId = useId()
  const [results, setResults] = useState(initial)
  const [revision, setRevision] = useState(0)
  const busy = Object.values(results).includes(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    function update(changes) {
      if (!signal.aborted) setResults(previous => ({ ...previous, ...changes }))
    }
    void checkBackend(signal, update)
    void checkEthereum(signal, update)
    return () => controller.abort()
  }, [revision])

  function refresh() {
    setResults(initial)
    setRevision(value => value + 1)
  }

  return <section className="connection-status" aria-labelledby={titleId}>
    <header className="connection-status__header">
      <h2 id={titleId}>État des connexions</h2>
      <button type="button" onClick={refresh} disabled={busy}>
        <RefreshCw size={16} aria-hidden="true" />Actualiser
      </button>
    </header>
    <div className="connection-status__cards">
      {cards.map(({ key, label, icon: Icon, online, offline }) => {
        const result = results[key]
        return <article className="connection-status__card" key={key}>
          <h3><Icon size={19} aria-hidden="true" />{label}</h3>
          <div role="status" aria-atomic="true">
            <span className="connection-status__state" data-state={!result ? 'loading' : result.ok ? 'online' : 'offline'}>
              {!result && <LoaderCircle size={14} aria-hidden="true" />}
              {!result ? 'Vérification…' : result.ok ? online : offline}
            </span>
            {result?.chainId && <p>Chain ID <code>{result.chainId}</code></p>}
            {result?.error && <p>{result.error}</p>}
          </div>
        </article>
      })}
    </div>
  </section>
}
