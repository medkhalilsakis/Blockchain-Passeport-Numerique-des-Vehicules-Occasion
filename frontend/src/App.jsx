import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, Outlet, useOutletContext } from 'react-router'
import HomePage from './pages/public/HomePage.jsx'
import NotFoundPage from './pages/public/NotFoundPage.jsx'
import './App.css'

const AuthProvider = lazy(() => import('./context/AuthContext.jsx')
  .then(module => ({ default: module.AuthProvider })))
const ProtectedRoute = lazy(() => import('./components/layout/ProtectedRoute.jsx'))
const AccessDeniedPage = lazy(() => import('./pages/public/AccessDeniedPage.jsx'))
const LoginPage = lazy(() => import('./pages/public/LoginPage.jsx'))
const SearchVehiclePage = lazy(() => import('./pages/public/SearchVehiclePage.jsx'))
const VehicleHistoryPage = lazy(() => import('./pages/public/VehicleHistoryPage.jsx'))
const AdminLayout = lazy(() => import('./layouts/AdminLayout.jsx'))
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage.jsx'))
const GarageManagementPage = lazy(() => import('./pages/admin/GarageManagementPage.jsx'))
const VehicleManagementPage = lazy(() => import('./pages/admin/VehicleManagementPage.jsx'))
const VehicleRegistrationPage = lazy(() => import('./pages/admin/VehicleRegistrationPage.jsx'))
const GarageLayout = lazy(() => import('./layouts/GarageLayout.jsx'))
const GarageDashboardPage = lazy(() => import('./pages/garage/GarageDashboardPage.jsx'))
const GarageMaintenanceHistoryPage = lazy(() => import('./pages/garage/GarageDashboardPage.jsx')
  .then(module => ({ default: module.GarageMaintenanceHistoryPage })))
const GarageVehicleSearchPage = lazy(() => import('./pages/garage/GarageVehicleSearchPage.jsx'))
const AddMaintenancePage = lazy(() => import('./pages/garage/AddMaintenancePage.jsx'))
const OwnerLayout = lazy(() => import('./layouts/OwnerLayout.jsx'))
const OwnerDashboardPage = lazy(() => import('./pages/owner/OwnerDashboardPage.jsx'))
const OwnerProfilePage = lazy(() => import('./pages/owner/OwnerProfilePage.jsx'))
const OwnerReviewPage = lazy(() => import('./pages/owner/OwnerReviewPage.jsx'))
const GarageVehiclePage = lazy(() => import('./pages/garage/GarageMaintenancePages.jsx')
  .then(module => ({ default: module.GarageVehiclePage })))

function GaragePage({ component: Page }) {
  const workspace = useOutletContext()
  return <Page {...workspace} />
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<main className="at-entry" role="status">Chargement de votre espace…</main>}>
          <Routes>
            <Route element={<AuthProvider><Outlet /></AuthProvider>}>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchVehiclePage />} />
            <Route path="/vehicle/:publicId" element={<VehicleHistoryPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/access-denied" element={<AccessDeniedPage />} />
            <Route path="/owner/review/:token" element={<Navigate to="/owner" replace />} />
            <Route element={<ProtectedRoute requiredRole="OWNER" />}>
              <Route path="/owner" element={<OwnerLayout />}>
                <Route index element={<OwnerDashboardPage />} />
                <Route path="profile" element={<OwnerProfilePage />} />
                <Route path="requests/:requestId" element={<OwnerReviewPage />} />
              </Route>
            </Route>
            <Route element={<ProtectedRoute requiredRole="ADMIN" />}>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="garages" element={<GarageManagementPage />} />
                <Route path="garages/nouveau" element={<GarageManagementPage />} />
                <Route path="vehicles" element={<VehicleManagementPage />} />
                <Route path="vehicles/new" element={<VehicleRegistrationPage />} />
                <Route path="vehicules" element={<Navigate to="/admin/vehicles" replace />} />
              </Route>
            </Route>
            <Route element={<ProtectedRoute requiredRole="GARAGE" />}>
              <Route path="/garage" element={<GarageLayout />}>
                <Route index element={<GaragePage component={GarageDashboardPage} />} />
                <Route path="vehicules/recherche" element={<GaragePage component={GarageVehicleSearchPage} />} />
                <Route path="maintenance" element={<GaragePage component={GarageMaintenanceHistoryPage} />} />
                <Route path="maintenance/new" element={<GaragePage component={AddMaintenancePage} />} />
                <Route path="vehicules/:reference" element={<GaragePage component={GarageVehiclePage} />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
