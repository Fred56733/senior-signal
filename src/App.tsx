import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { DataProvider } from './context/DataContext'
import { ErrorProvider } from './context/ErrorContext'
import { ErrorBoundary } from './components/ErrorBoundary'

// Layouts
import { CaretakerLayout } from './components/layout/CaretakerLayout'
import { PatientLayout } from './components/layout/PatientLayout'
import { FamilyLayout } from './components/layout/FamilyLayout'
import { AdminLayout } from './components/layout/AdminLayout'

// Public pages
import Landing from './pages/Landing'
import Login from './pages/Login'
import Signup from './pages/Signup'
import InviteAccept from './pages/InviteAccept'

// Caretaker pages
import CaretakerDashboard from './pages/caretaker/Dashboard'
import Schedule from './pages/caretaker/Schedule'
import Patients from './pages/caretaker/Patients'
import AddPatient from './pages/caretaker/AddPatient'
import PatientDetail from './pages/caretaker/PatientDetail'
import EditPatient from './pages/caretaker/EditPatient'
import Alerts from './pages/caretaker/Alerts'
import Reminders from './pages/caretaker/Reminders'
import Appointments from './pages/caretaker/Appointments'
import Notes from './pages/caretaker/Notes'
import CaretakerSettings from './pages/caretaker/Settings'

// Patient pages
import PatientHome from './pages/patient/Home'
import PatientReminders from './pages/patient/Reminders'
import PatientAppointments from './pages/patient/Appointments'
import PatientContact from './pages/patient/Contact'
import PatientNotes from './pages/patient/Notes'

// Family pages
import FamilyDashboard from './pages/family/Dashboard'
import FamilyUpdates from './pages/family/Updates'
import FamilyAlerts from './pages/family/Alerts'
import FamilySettings from './pages/family/Settings'

// Admin pages
import AdminDashboard from './pages/admin/Dashboard'
import AdminCaretakers from './pages/admin/Caretakers'
import AdminPatients from './pages/admin/Patients'
import AdminAlerts from './pages/admin/Alerts'
import AdminSettings from './pages/admin/Settings'
const AdminAnalytics      = lazy(() => import('./pages/admin/Analytics'))
const AdminLeaderboard    = lazy(() => import('./pages/admin/Leaderboard'))
const AdminAuditLog       = lazy(() => import('./pages/admin/AuditLog'))
const AdminUserManagement = lazy(() => import('./pages/admin/UserManagement'))

// ── Route guards ──────────────────────────────────────────────────────────────

function RequireAuth({ children, role }: { children: React.ReactNode; role?: string | string[] }) {
  const { user, isLoading } = useAuth()
  if (isLoading) return <div className="min-h-screen flex items-center justify-center"><div className="animate-spin h-8 w-8 border-2 border-brand-600 border-t-transparent rounded-full" /></div>
  if (!user) return <Navigate to="/login" replace />
  if (role) {
    const allowed = Array.isArray(role) ? role : [role]
    if (!allowed.includes(user.role)) return <Navigate to="/" replace />
  }
  return <>{children}</>
}

function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()
  const [searchParams] = useSearchParams()
  if (isLoading) return null
  // Allow logged-in users through if they're accepting an invite
  if (user && !searchParams.get('token')) {
    if (user.role === 'admin') return <Navigate to="/admin" replace />
    if (user.role === 'caretaker') return <Navigate to="/caretaker" replace />
    if (user.role === 'patient') return <Navigate to="/patient" replace />
    if (user.role === 'family') return <Navigate to="/family" replace />
  }
  return <>{children}</>
}

// ── App ───────────────────────────────────────────────────────────────────────

function AppRoutes() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/" element={<RedirectIfAuthed><Landing /></RedirectIfAuthed>} />
      <Route path="/login" element={<RedirectIfAuthed><Login /></RedirectIfAuthed>} />
      <Route path="/signup" element={<RedirectIfAuthed><Signup /></RedirectIfAuthed>} />
      <Route path="/invite/:token" element={<InviteAccept />} />

      {/* Caretaker */}
      <Route path="/caretaker" element={
        <RequireAuth role={['admin', 'caretaker']}>
          <ErrorBoundary context="CaretakerPortal">
            <CaretakerLayout />
          </ErrorBoundary>
        </RequireAuth>
      }>
        <Route index element={<CaretakerDashboard />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="patients" element={<Patients />} />
        <Route path="patients/add" element={<AddPatient />} />
        <Route path="patients/:id" element={<PatientDetail />} />
        <Route path="patients/:id/edit" element={<EditPatient />} />
        <Route path="alerts" element={<Alerts />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="appointments" element={<Appointments />} />
        <Route path="notes" element={<Notes />} />
        <Route path="settings" element={<CaretakerSettings />} />
      </Route>

      {/* Patient */}
      <Route path="/patient" element={
        <RequireAuth role="patient">
          <ErrorBoundary context="PatientPortal">
            <PatientLayout />
          </ErrorBoundary>
        </RequireAuth>
      }>
        <Route index element={<PatientHome />} />
        <Route path="reminders" element={<PatientReminders />} />
        <Route path="appointments" element={<PatientAppointments />} />
        <Route path="notes" element={<PatientNotes />} />
        <Route path="contact" element={<PatientContact />} />
      </Route>

      {/* Family */}
      <Route path="/family" element={
        <RequireAuth role="family">
          <ErrorBoundary context="FamilyPortal">
            <FamilyLayout />
          </ErrorBoundary>
        </RequireAuth>
      }>
        <Route index element={<FamilyDashboard />} />
        <Route path="updates" element={<FamilyUpdates />} />
        <Route path="alerts" element={<FamilyAlerts />} />
        <Route path="settings" element={<FamilySettings />} />
      </Route>

      {/* Admin */}
      <Route path="/admin" element={
        <RequireAuth role="admin">
          <ErrorBoundary context="AdminPortal">
            <AdminLayout />
          </ErrorBoundary>
        </RequireAuth>
      }>
        <Route index element={<AdminDashboard />} />
        <Route path="caretakers" element={<AdminCaretakers />} />
        <Route path="patients" element={<AdminPatients />} />
        <Route path="analytics"   element={<Suspense fallback={<div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-2 border-brand-600 border-t-transparent rounded-full" /></div>}><AdminAnalytics /></Suspense>} />
        <Route path="leaderboard" element={<Suspense fallback={<div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-2 border-brand-600 border-t-transparent rounded-full" /></div>}><AdminLeaderboard /></Suspense>} />
        <Route path="audit"       element={<Suspense fallback={<div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-2 border-brand-600 border-t-transparent rounded-full" /></div>}><AdminAuditLog /></Suspense>} />
        <Route path="users"       element={<Suspense fallback={<div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-2 border-brand-600 border-t-transparent rounded-full" /></div>}><AdminUserManagement /></Suspense>} />
        <Route path="alerts" element={<AdminAlerts />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ErrorProvider>
        <AuthProvider>
          <DataProvider>
            <ErrorBoundary context="App">
              <AppRoutes />
            </ErrorBoundary>
          </DataProvider>
        </AuthProvider>
      </ErrorProvider>
    </BrowserRouter>
  )
}
