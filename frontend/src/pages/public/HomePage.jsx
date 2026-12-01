import {
  ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, Blocks, FileWarning, Fingerprint,
  Gauge, Handshake, History, Search, Wrench,
} from 'lucide-react'
import roadPhoto from '../../assets/home/autotrust-route.webp'
import workshopPhoto from '../../assets/home/atelier.webp'
import { PublicFooter, PublicHeader } from './PublicNavigation.jsx'

const risks = [
  { icon: Gauge, title: 'Fraude au kilométrage', text: 'Un compteur modifié peut masquer l’usure réelle d’un véhicule.' },
  { icon: FileWarning, title: 'Faux historiques', text: 'Un carnet incomplet ou une facture falsifiée peuvent dissimuler des interventions importantes.' },
  { icon: Handshake, title: 'Manque de confiance', text: 'Sur le marché de l’occasion, il est difficile de se fier à un entretien annoncé sans justificatif.' },
]

const steps = [
  { icon: Wrench, title: 'Le garage enregistre l’intervention', text: 'Un garage agréé et autorisé par le propriétaire renseigne le type d’entretien, le kilométrage relevé et le justificatif associé.' },
  { icon: Blocks, title: 'La blockchain conserve la preuve', text: 'La transaction inscrit une référence datée et l’empreinte numérique du justificatif dans le registre.' },
  { icon: Search, title: 'L’acheteur consulte l’historique', text: 'La matricule du véhicule permet de retrouver les interventions enregistrées avant de prendre une décision.' },
]

const benefits = [
  { icon: History, title: 'Historique traçable', text: 'Retrouvez les interventions enregistrées dans leur ordre chronologique.' },
  { icon: Gauge, title: 'Kilométrages vérifiables', text: 'Comparez les relevés successifs pour repérer une incohérence.' },
  { icon: BadgeCheck, title: 'Garages autorisés', text: 'Chaque intervention est associée au portefeuille du garage qui l’a signée.' },
  { icon: Fingerprint, title: 'Documents avec empreintes numériques', text: 'L’empreinte permet de vérifier si le contenu d’un justificatif a changé.' },
]

function SearchLink() {
  return <a className="at-button at-primary" href="/search"><Search size={18} aria-hidden="true" /> Vérifier un véhicule</a>
}

export default function HomePage() {
  return (
    <div className="at-home" id="accueil">
      <a className="at-skip" href="#contenu">Aller au contenu</a>
      <PublicHeader />
      <main id="contenu">
        <section className="at-hero" aria-labelledby="at-title">
          <img className="at-road" src={roadPhoto} width="2000" height="1334" fetchPriority="high"
            alt="Berline sportive noire photographiée de trois quarts arrière sur la route." />
          <div className="at-shade" aria-hidden="true" />
          <div className="at-container at-hero-inner">
            <div className="at-hero-copy">
              <p className="at-category">Passeport numérique automobile</p>
              <h1 id="at-title"><span>Le passé d'une voiture</span>{' '}<span>ne doit plus être</span>{' '}<em>un mystère.</em></h1>
              <p className="at-intro">AutoTrust vous permet de consulter un historique de maintenance vérifiable grâce à la blockchain.</p>
              <div className="at-hero-actions">
                <SearchLink />
                <a className="at-button at-secondary" href="/login">Connexion MetaMask <ArrowUpRight size={17} aria-hidden="true" /></a>
              </div>
            </div>
            <div className="at-scan" aria-hidden="true"><i /><i /><i /><i /></div>
            <a className="at-scroll" href="#risques" aria-label="Découvrir les risques de l’occasion"><ArrowDown size={18} /></a>
          </div>
        </section>

        <section id="risques" className="at-container at-section" aria-labelledby="at-risks-title">
          <div className="at-heading-line"><h2 id="at-risks-title">Les risques de <em>l’occasion.</em></h2></div>
          <ul className="at-risks">
            {risks.map(({ icon: Icon, title, text }) => (
              <li key={title}><span className="at-icon" aria-hidden="true"><Icon /></span><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ul>
        </section>

        <section className="at-method" id="fonctionnement" aria-labelledby="at-method-title">
          <div className="at-container at-method-grid">
            <img className="at-workshop" src={workshopPhoto} width="1000" height="1000" loading="lazy"
              alt="Un mécanicien intervient sur le moteur d’un véhicule dans son atelier." />
            <div>
              <h2 id="at-method-title">Comment fonctionne <em>AutoTrust&nbsp;?</em></h2>
              <ol className="at-steps">
                {steps.map(({ icon: Icon, title, text }) => (
                  <li key={title}><span className="at-icon" aria-hidden="true"><Icon /></span><div><h3>{title}</h3><p>{text}</p></div></li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="avantages" className="at-container at-section" aria-labelledby="at-benefits-title">
          <div className="at-heading-line"><h2 id="at-benefits-title">Les avantages du <em>passeport.</em></h2></div>
          <ul className="at-benefits">
            {benefits.map(({ icon: Icon, title, text }) => (
              <li key={title}><Icon aria-hidden="true" /><div><h3>{title}</h3><p>{text}</p></div></li>
            ))}
          </ul>
        </section>

        <section className="at-cta" aria-labelledby="at-cta-title">
          <div className="at-container at-cta-inner">
            <h2 id="at-cta-title">Avant d'acheter, <em>vérifiez son historique.</em></h2>
            <a className="at-button at-primary" href="/search">Vérifier un véhicule <ArrowRight size={18} aria-hidden="true" /></a>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  )
}
