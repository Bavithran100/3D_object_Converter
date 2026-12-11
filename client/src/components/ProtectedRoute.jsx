import { Loader2 } from 'lucide-react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth'

export function ProtectedRoute({ requiredRole }) {
  const { isAuthenticated, user, initializing } = useAuth()
  const location = useLocation()

  if (initializing) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#080a0f] text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
        <p className="mt-3 font-mono text-xs tracking-widest text-slate-400 uppercase">
          Restoring secure session...
        </p>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  if (requiredRole && user?.role !== requiredRole) {
    return <Navigate to="/studio" replace />
  }

  return <Outlet />
}
