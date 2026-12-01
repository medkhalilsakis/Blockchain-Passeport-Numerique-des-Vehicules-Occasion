import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../../context/AuthContext.jsx'

export default function ProtectedRoute({ requiredRole }) {
  const { user, busy } = useAuth()
  const { pathname } = useLocation()
  if (busy) return <main className="at-entry" role="status">Vérification de la session…</main>
  if (!user) return <Navigate to="/login" state={{ requiredRole, pathname }} replace />
  if (!user.roles.includes(requiredRole)) return <Navigate to="/access-denied" replace />
  return <Outlet key={user.address} />
}
