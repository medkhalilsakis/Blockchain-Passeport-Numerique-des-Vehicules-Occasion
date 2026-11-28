import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'

export default function NotFoundPage() {
  return <main className="at-entry">
    <h1>Page introuvable</h1>
    <p>Vérifiez l’adresse de la page ou revenez à l’accueil AutoTrust.</p>
    <Link to="/"><ArrowLeft size={17} aria-hidden="true" />Retour à l’accueil</Link>
  </main>
}
