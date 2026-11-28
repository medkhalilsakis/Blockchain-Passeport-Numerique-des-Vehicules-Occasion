import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { ArrowUpRight, Menu, ShieldCheck, X } from 'lucide-react'
import './HomePage.css'

const navigation = [
  { label: 'Accueil', href: '#accueil' },
  { label: 'Fonctionnement', href: '#fonctionnement' },
  { label: 'Avantages', href: '#avantages' },
  { label: 'Vérifier un véhicule', href: '/search' },
]

function publicHref(href, home) {
  return !home && href.startsWith('#') ? '/' + href : href
}

function Brand({ home }) {
  return (
    <a className="at-brand" href={home ? '#accueil' : '/'} aria-label="AutoTrust — Accueil">
      <span className="at-brand-mark"><ShieldCheck aria-hidden="true" /></span>
      <span>Auto<span className="at-brand-accent">Trust</span></span>
    </a>
  )
}

export function PublicHeader() {
  const { pathname } = useLocation()
  const home = pathname === '/'
  const [open, setOpen] = useState(false)
  const [activeHash, setActiveHash] = useState(() => window.location.hash || '#accueil')
  const toggle = useRef(null)

  useEffect(() => {
    const sync = () => { setActiveHash(window.location.hash || '#accueil'); setOpen(false) }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  function handleEscape(event) {
    if (open && event.key === 'Escape') {
      setOpen(false)
      toggle.current?.focus()
    }
  }

  return (
    <header className="at-header" onKeyDown={handleEscape}>
      <div className="at-container at-header-row">
        <Brand home={home} />
        <nav id="at-navigation" aria-label="Navigation principale" className={`at-nav${open ? ' is-open' : ''}`}>
          {navigation.map(({ label, href }) => (
            <a key={href} href={publicHref(href, home)}
              aria-current={home && href === activeHash ? 'location' : pathname === href ? 'page' : undefined}
              onClick={() => setOpen(false)}>{label}</a>
          ))}
        </nav>
        <div className="at-header-actions">
          <a className="at-login" href="/login">Connexion <ArrowUpRight size={16} aria-hidden="true" /></a>
          <button ref={toggle} className="at-toggle" type="button" aria-controls="at-navigation"
            aria-expanded={open} aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} onClick={() => setOpen(!open)}>
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  )
}

export function PublicFooter() {
  const home = useLocation().pathname === '/'
  return (
    <footer className="at-container at-footer">
      <div><Brand home={home} /><p>Le passeport numérique de maintenance des véhicules d’occasion.</p></div>
      <nav aria-label="Navigation de pied de page">
        {navigation.map(({ label, href }) => <a key={href} href={publicHref(href, home)}>{label}</a>)}
        <a href="/login">Connexion</a>
      </nav>
      <small>© {new Date().getFullYear()} AutoTrust</small>
    </footer>
  )
}
