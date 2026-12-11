import { Activity, Cpu, ExternalLink, Shield, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Navbar } from '../components/Navbar'
import { useAuth } from '../context/useAuth'
import { api } from '../lib/api'

export function AdminPage() {
  const { user: currentAdmin } = useAuth()
  const [stats, setStats] = useState(null)
  const [users, setUsers] = useState([])
  const [jobs, setJobs] = useState([])
  const [tab, setTab] = useState('users')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      api.get('/admin/stats'),
      api.get('/admin/users'),
      api.get('/admin/jobs'),
    ])
      .then(([statsRes, usersRes, jobsRes]) => {
        if (!active) return
        setStats(statsRes.data)
        setUsers(usersRes.data)
        setJobs(jobsRes.data)
      })
      .catch((err) => {
        if (active) {
          setError(err.response?.data?.detail || 'Failed to load admin telemetry.')
        }
      })
    return () => {
      active = false
    }
  }, [])

  async function handleUserUpdate(userId, patch) {
    setError('')
    try {
      const res = await api.patch(`/admin/users/${userId}`, patch)
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.data : u)))
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not update user.')
    }
  }

  return (
    <div className="min-h-screen bg-[#080a0f]">
      <Navbar />

      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Admin Console</h1>
            <p className="mt-1 text-sm text-slate-400">
              Manage role-based accounts, AI provider status, and platform-wide 3D generation jobs.
            </p>
          </div>
          {stats && (
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0d1119] px-3.5 py-2 font-mono text-xs text-slate-300">
              <Cpu className="h-4 w-4 text-cyan-400" />
              <span>PROVIDER: {stats.ai_provider}</span>
              <span className="text-slate-600">|</span>
              <span>SPACE: {stats.hf_space_id}</span>
              <span className="text-slate-600">|</span>
              <span className={stats.vision_enabled ? 'text-emerald-300' : 'text-amber-300'}>
                GROQ VISION: {stats.vision_enabled ? 'ON' : 'KEY NOT SET'}
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        {stats && (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Total Users', value: stats.total_users, sub: `${stats.active_users} active`, icon: Users },
              { label: 'Total 3D Jobs', value: stats.total_jobs, sub: `${stats.active_jobs} running`, icon: Activity },
              { label: 'Completed Models', value: stats.completed_jobs, sub: 'Export-ready meshes', icon: Shield },
              { label: 'Failed Jobs', value: stats.failed_jobs, sub: 'Check job error logs', icon: Cpu },
            ].map((card) => {
              const Icon = card.icon
              return (
                <div key={card.label} className="rounded-2xl border border-white/10 bg-[#0d1119] p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">{card.label}</span>
                    <Icon className="h-4 w-4 text-cyan-400" />
                  </div>
                  <p className="mt-2 font-display text-3xl font-bold text-white">{card.value}</p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">{card.sub}</p>
                </div>
              )
            })}
          </div>
        )}

        {/* Tabs */}
        <div className="mt-8 flex items-center gap-2 border-b border-white/10 pb-3">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'users'
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Users ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('jobs')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'jobs'
                ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            All Generations ({jobs.length})
          </button>
        </div>

        {tab === 'users' ? (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10 bg-[#0d1119]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 font-mono text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">3D Jobs</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {users.map((u) => {
                  const isSelf = u.id === currentAdmin?.id
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">{u.name}</p>
                        <p className="font-mono text-[11px] text-slate-400">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            u.role === 'admin'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-cyan-500/15 text-cyan-300'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={u.is_active ? 'text-emerald-300' : 'text-rose-300'}>
                          {u.is_active ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">{u.job_count}</td>
                      <td className="space-x-2 px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() =>
                            handleUserUpdate(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })
                          }
                          className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-200 hover:bg-white/5 disabled:opacity-40"
                        >
                          Make {u.role === 'admin' ? 'User' : 'Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => handleUserUpdate(u.id, { is_active: !u.is_active })}
                          className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-200 hover:bg-white/5 disabled:opacity-40"
                        >
                          {u.is_active ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10 bg-[#0d1119]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 font-mono text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Object</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{job.object_name || 'Untitled'}</p>
                      {job.error_message && (
                        <p className="max-w-md truncate text-[11px] text-rose-300">{job.error_message}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">{job.mode}</td>
                    <td className="px-4 py-3 font-mono">{job.status}</td>
                    <td className="px-4 py-3 font-mono text-slate-400">{job.provider_used || '—'}</td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {job.duration_seconds ? `${job.duration_seconds}s` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/studio/${job.id}`}
                        className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  )
}
