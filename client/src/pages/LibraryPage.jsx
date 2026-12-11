import { Box, Download, ExternalLink, Loader2, Search, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Navbar } from '../components/Navbar'
import { api } from '../lib/api'
import { fetchAuthorizedBlobUrl, triggerAuthorizedDownload } from '../lib/downloads'

function JobThumbnail({ job }) {
  const [src, setSrc] = useState(null)

  useEffect(() => {
    if (!job.has_preview_image) return
    let active = true
    let createdUrl = null
    fetchAuthorizedBlobUrl(`/generations/${job.id}/preview-image`)
      .then((url) => {
        if (active) {
          createdUrl = url
          setSrc(url)
        } else {
          URL.revokeObjectURL(url)
        }
      })
      .catch(() => {})
    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [job.id, job.has_preview_image])

  return (
    <div className="bg-cad-grid flex h-40 items-center justify-center overflow-hidden border-b border-white/10 bg-[#080a0f]">
      {src ? (
        <img src={src} alt={job.object_name || '3D Asset'} className="h-full w-full object-contain p-3" />
      ) : (
        <Box className="h-12 w-12 text-slate-700" />
      )}
    </div>
  )
}

export function LibraryPage() {
  const [jobs, setJobs] = useState([])
  const [search, setSearch] = useState('')
  const [modeFilter, setModeFilter] = useState('all')
  const [loading, setLoading] = useState(true)

  async function loadJobs(query = '') {
    setLoading(true)
    try {
      const res = await api.get('/generations', { params: query ? { search: query } : {} })
      setJobs(res.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    api
      .get('/generations')
      .then((res) => {
        if (active) setJobs(res.data)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleDelete(jobId) {
    await api.delete(`/generations/${jobId}`)
    setJobs((prev) => prev.filter((j) => j.id !== jobId))
  }

  const filtered = jobs.filter((j) => (modeFilter === 'all' ? true : j.mode === modeFilter))

  return (
    <div className="min-h-screen bg-[#080a0f]">
      <Navbar />

      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">3D Asset Library</h1>
            <p className="mt-1 text-sm text-slate-400">
              Inspect, re-open in 3D Studio, or export any of your generated models.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  loadJobs(e.target.value)
                }}
                placeholder="Search objects or categories..."
                className="rounded-xl border border-white/10 bg-[#0d1119] py-2 pr-3 pl-9 text-sm text-white placeholder-slate-500 focus:border-cyan-400/60 focus:outline-none"
              />
            </div>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#0d1119] px-3 py-2 text-sm text-slate-200 focus:outline-none"
            >
              <option value="all">All Modes</option>
              <option value="image">Image-to-3D</option>
              <option value="multi_image">Multi-View</option>
              <option value="text">Text-to-3D</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-white/15 bg-[#0d1119]/60 p-12 text-center">
            <Box className="mx-auto h-10 w-10 text-slate-600" />
            <h2 className="mt-3 font-display text-lg font-semibold text-white">No 3D assets yet</h2>
            <p className="mt-1 text-sm text-slate-400">
              Head to the 3D Studio to convert your first photo or text prompt into a 3D model.
            </p>
            <Link
              to="/studio"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:brightness-110"
            >
              Open 3D Studio
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((job) => (
              <div
                key={job.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d1119] transition hover:border-cyan-400/35"
              >
                <JobThumbnail job={job} />
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate font-display text-sm font-bold text-white">
                        {job.object_name || 'Untitled Asset'}
                      </h3>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : job.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>

                    <p className="mt-1 font-mono text-[11px] text-slate-400">
                      {job.mode.replace('_', '-')} · {job.category || 'Object'}
                      {job.mesh_stats?.faces ? ` · ${job.mesh_stats.faces.toLocaleString()} faces` : ''}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                    <Link
                      to={`/studio/${job.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Inspect 3D
                    </Link>

                    <div className="flex items-center gap-1">
                      {job.has_stl && (
                        <button
                          type="button"
                          onClick={() => triggerAuthorizedDownload(job.id, 'stl', job.object_name)}
                          title="Download STL"
                          className="rounded-lg border border-white/10 px-2 py-1.5 font-mono text-[10px] text-emerald-300 hover:bg-white/5"
                        >
                          STL
                        </button>
                      )}
                      {job.has_glb && (
                        <button
                          type="button"
                          onClick={() => triggerAuthorizedDownload(job.id, 'glb', job.object_name)}
                          title="Download GLB"
                          className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/5"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(job.id)}
                        title="Delete asset"
                        className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:border-rose-400/40 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
