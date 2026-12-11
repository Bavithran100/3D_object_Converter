import { Box, FolderKanban, LogOut, ShieldCheck, Sparkles } from 'lucide-react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'

export function Navbar() {
  const { user, isAdmin, logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  const navItemClass = ({ isActive }) =>
    `inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      isActive
        ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/30'
        : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
    }`

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-white/10 bg-[#0b0e15]/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link to="/studio" className="flex items-center gap-2.5 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-indigo-500 text-slate-950 shadow-lg shadow-cyan-500/20">
              <Box className="h-4 w-4 stroke-[2.5]" />
            </div>
            <div className="leading-tight">
              <span className="font-display text-base font-bold tracking-tight text-white">
                Triplex<span className="text-cyan-400">3D</span>
              </span>
              <span className="ml-2 hidden rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
                TRELLIS STUDIO
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-1.5 md:flex">
            <NavLink to="/studio" className={navItemClass}>
              <Sparkles className="h-4 w-4" />
              3D Studio
            </NavLink>
            <NavLink to="/library" className={navItemClass}>
              <FolderKanban className="h-4 w-4" />
              Asset Library
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={navItemClass}>
                <ShieldCheck className="h-4 w-4" />
                Admin Console
              </NavLink>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {/* Mobile compact nav */}
          <div className="flex items-center gap-1 md:hidden">
            <NavLink to="/studio" className={navItemClass} title="3D Studio">
              <Sparkles className="h-4 w-4" />
            </NavLink>
            <NavLink to="/library" className={navItemClass} title="Library">
              <FolderKanban className="h-4 w-4" />
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={navItemClass} title="Admin">
                <ShieldCheck className="h-4 w-4" />
              </NavLink>
            )}
          </div>

          <div className="hidden items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 sm:flex">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="max-w-[140px] truncate text-xs font-medium text-slate-200">
              {user?.name}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                isAdmin
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-cyan-500/15 text-cyan-300'
              }`}
            >
              {user?.role}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-200"
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  )
}
