import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../../context/AuthContext.jsx'

export default function ProtectedRoute({ requiredRole }) {
  const { user, busy } = useAuth()
  if (busy) return <main className="at-entry" role="status">Vérification de la session…</main>
  if (!user) return <Navigate to="/login" replace />
  const allowed = requiredRole === 'OWNER' ? user.ownsVehicle : requiredRole === 'GARAGE' ? user.authorizedGarage : user.role === requiredRole
  if (!allowed) return <Navigate to="/access-denied" replace />
  return <Outlet key={user.address} />
}
