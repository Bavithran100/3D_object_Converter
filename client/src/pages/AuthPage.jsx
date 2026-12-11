import { ArrowRight, Box, Cpu, Lock, Mail, ShieldCheck, Sparkles, User } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'

export function AuthPage({ mode = 'login' }) {
  const isRegister = mode === 'register'
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const redirectTo = location.state?.from?.pathname || '/studio'

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (isRegister) {
        await register(name, email, password)
      } else {
        await login(email, password)
      }
      navigate(redirectTo, { replace: true })
    } catch (err) {
      setError(err.response?.data?.detail || 'Authentication failed. Please check your details.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-cad-grid flex min-h-screen items-center justify-center bg-[#080a0f] px-4 py-10">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-[#0d1119]/95 shadow-2xl shadow-black/60 lg:grid-cols-12">
        {/* Left Hero Showcase */}
        <div className="relative flex flex-col justify-between border-b border-white/10 bg-gradient-to-br from-[#0e1726] via-[#0b101b] to-[#080a0f] p-8 lg:col-span-6 lg:border-r lg:border-b-0 lg:p-10">
          <div>
            <div className="inline-flex items-center gap-2.5 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              Powered by TRELLIS + Groq Vision + Trimesh
            </div>

            <div className="mt-6 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 text-slate-950 shadow-lg shadow-cyan-500/20">
                <Box className="h-6 w-6 stroke-[2.5]" />
              </div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-white">
                Triplex<span className="text-cyan-400">3D</span>
              </h1>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Turn product photos, multi-angle snapshots, or text descriptions into textured,
              interactive 3D meshes and 3D-printable STL files in seconds.
            </p>
          </div>

          <div className="mt-8 space-y-3">
            <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
              <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
              <div>
                <p className="text-xs font-semibold text-white">AI 3D Reconstruction & Recognition</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Foreground extraction, Groq Vision dimension estimation, and TRELLIS textured mesh generation.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <p className="text-xs font-semibold text-white">Zero-Storage Token Security</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Short-lived JWT access tokens stay strictly in JS memory with rotating HttpOnly refresh cookies.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Auth Form */}
        <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-10">
          <h2 className="font-display text-2xl font-bold text-white">
            {isRegister ? 'Create your studio account' : 'Welcome back'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            {isRegister
              ? 'Start generating and exporting GLB, OBJ, and printable STL models.'
              : 'Sign in to access your 3D Studio and saved asset library.'}
          </p>

          {error && (
            <div className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {isRegister && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Full Name</label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full rounded-xl border border-white/10 bg-[#080b12] py-2.5 pr-4 pl-10 text-sm text-white placeholder-slate-500 transition focus:border-cyan-400/60 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Email Address</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/10 bg-[#080b12] py-2.5 pr-4 pl-10 text-sm text-white placeholder-slate-500 transition focus:border-cyan-400/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  minLength={isRegister ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isRegister ? 'Minimum 8 characters' : 'Enter your password'}
                  className="w-full rounded-xl border border-white/10 bg-[#080b12] py-2.5 pr-4 pl-10 text-sm text-white placeholder-slate-500 transition focus:border-cyan-400/60 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              {submitting ? 'Authenticating...' : isRegister ? 'Create Studio Account' : 'Sign In'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            {isRegister ? 'Already have an account? ' : "Don't have an account yet? "}
            <Link
              to={isRegister ? '/login' : '/register'}
              className="font-semibold text-cyan-400 hover:text-cyan-300"
            >
              {isRegister ? 'Sign in' : 'Create one'}
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
