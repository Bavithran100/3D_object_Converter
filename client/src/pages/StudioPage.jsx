import {
  AlertCircle,
  CheckCircle2,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Printer,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Navbar } from '../components/Navbar'
import { ThreeViewport } from '../components/ThreeViewport'
import { api } from '../lib/api'
import { fetchAuthorizedBlobUrl, triggerAuthorizedDownload } from '../lib/downloads'

const PIPELINE_STEPS = [
  { key: 'queued', label: 'Job Queued', threshold: 5 },
  { key: 'preprocessing', label: 'Background Removal & Framing', threshold: 15 },
  { key: 'vision_analysis', label: 'Groq Vision & Scale Estimation', threshold: 35 },
  { key: 'reconstructing_3d', label: 'TRELLIS 3D Mesh Synthesis', threshold: 60 },
  { key: 'mesh_processing', label: 'Trimesh Repair & STL Export', threshold: 85 },
]

const SAMPLE_PROMPTS = [
  'Minimalist ceramic coffee mug with curved handle',
  'Vintage brass desk lamp with articulated arm',
  'Futuristic ergonomic gaming mouse',
  'Low-poly stylized pine tree miniature',
]

export function StudioPage() {
  const { jobId: routeJobId } = useParams()
  const navigate = useNavigate()
  const fileInputRef = useRef(null)

  const [mode, setMode] = useState('image') // 'image' | 'multi_image' | 'text'
  const [selectedFiles, setSelectedFiles] = useState([])
  const [prompt, setPrompt] = useState('')
  const [enhancePrompt, setEnhancePrompt] = useState(true)
  const [textureSize, setTextureSize] = useState(1024)
  const [seed, setSeed] = useState(42)

  const [activeJob, setActiveJob] = useState(null)
  const [glbBlobUrl, setGlbBlobUrl] = useState(null)
  const [previewImgUrl, setPreviewImgUrl] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [downloadingFmt, setDownloadingFmt] = useState('')
  const [error, setError] = useState('')
  const [dragActive, setDragActive] = useState(false)

  // Local previews for selected files
  const localFilePreviews = useMemo(
    () =>
      selectedFiles.map((file) => ({
        name: file.name,
        sizeKb: Math.round(file.size / 1024),
        url: URL.createObjectURL(file),
      })),
    [selectedFiles]
  )

  useEffect(() => {
    return () => {
      localFilePreviews.forEach((p) => URL.revokeObjectURL(p.url))
    }
  }, [localFilePreviews])

  // Load job if navigated to /studio/:jobId
  useEffect(() => {
    if (!routeJobId) return
    let active = true
    api
      .get(`/generations/${routeJobId}`)
      .then((res) => {
        if (active) setActiveJob(res.data)
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.detail || 'Could not load 3D job.')
      })
    return () => {
      active = false
    }
  }, [routeJobId])

  // Poll active job until completed or failed
  useEffect(() => {
    if (!activeJob?.id) return
    if (activeJob.status === 'completed' || activeJob.status === 'failed') return

    const timer = setInterval(async () => {
      try {
        const res = await api.get(`/generations/${activeJob.id}`)
        setActiveJob(res.data)
      } catch (err) {
        console.error('Job poll error:', err)
      }
    }, 1500)

    return () => clearInterval(timer)
  }, [activeJob?.id, activeJob?.status])

  // Fetch GLB and processed preview image blobs once completed
  useEffect(() => {
    let revokedGlb = null
    let revokedPreview = null
    let cancelled = false

    async function loadAssets() {
      if (!activeJob?.id) return

      if (activeJob.has_preview_image) {
        try {
          const imgUrl = await fetchAuthorizedBlobUrl(`/generations/${activeJob.id}/preview-image`)
          if (!cancelled) {
            revokedPreview = imgUrl
            setPreviewImgUrl(imgUrl)
          } else {
            URL.revokeObjectURL(imgUrl)
          }
        } catch {
          // Non-fatal
        }
      } else {
        setPreviewImgUrl(null)
      }

      if (activeJob.status === 'completed' && activeJob.has_glb) {
        try {
          const modelUrl = await fetchAuthorizedBlobUrl(`/generations/${activeJob.id}/download/glb`)
          if (!cancelled) {
            revokedGlb = modelUrl
            setGlbBlobUrl(modelUrl)
          } else {
            URL.revokeObjectURL(modelUrl)
          }
        } catch {
          if (!cancelled) {
            setError('Failed to download GLB preview for viewport.')
          }
        }
      } else {
        setGlbBlobUrl(null)
      }
    }

    loadAssets()
    return () => {
      cancelled = true
      if (revokedGlb) URL.revokeObjectURL(revokedGlb)
      if (revokedPreview) URL.revokeObjectURL(revokedPreview)
    }
  }, [activeJob?.id, activeJob?.status, activeJob?.has_glb, activeJob?.has_preview_image])

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) =>
      ['image/png', 'image/jpeg', 'image/webp'].includes(f.type)
    )
    if (incoming.length === 0) {
      setError('Please select PNG, JPG, or WEBP images.')
      return
    }
    setError('')
    if (mode === 'image') {
      setSelectedFiles([incoming[0]])
    } else {
      setSelectedFiles((prev) => [...prev, ...incoming].slice(0, 4))
    }
  }

  function removeFile(idx) {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
  }

  async function handleGenerate(e) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    setGlbBlobUrl(null)
    setPreviewImgUrl(null)

    try {
      let res
      if (mode === 'text') {
        if (prompt.trim().length < 3) {
          setError('Please enter a descriptive prompt (at least 3 characters).')
          setSubmitting(false)
          return
        }
        res = await api.post('/generations/text', {
          prompt: prompt.trim(),
          enhance_prompt: enhancePrompt,
          seed: Number(seed) || 42,
          texture_size: Number(textureSize) || 1024,
        })
      } else {
        if (selectedFiles.length === 0) {
          setError('Please upload at least one object image.')
          setSubmitting(false)
          return
        }
        const formData = new FormData()
        selectedFiles.forEach((f) => formData.append('files', f))
        formData.append('seed', String(Number(seed) || 42))
        formData.append('texture_size', String(Number(textureSize) || 1024))

        res = await api.post('/generations/image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      }

      setActiveJob(res.data)
      navigate(`/studio/${res.data.id}`, { replace: true })
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to start 3D generation.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDownload(fmt) {
    if (!activeJob?.id) return
    setDownloadingFmt(fmt)
    try {
      await triggerAuthorizedDownload(activeJob.id, fmt, activeJob.object_name)
    } catch (err) {
      setError(err.response?.data?.detail || `Failed to export .${fmt.toUpperCase()} file.`)
    } finally {
      setDownloadingFmt('')
    }
  }

  const isRunning =
    activeJob && activeJob.status !== 'completed' && activeJob.status !== 'failed'

  const activeDimensions =
    activeJob?.mesh_stats?.bounding_box_cm || activeJob?.estimated_dimensions_cm

  return (
    <div className="flex min-h-screen flex-col bg-[#080a0f]">
      <Navbar />

      <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12 lg:p-6">
        {/* Left Workbench Controls */}
        <section className="flex flex-col gap-4 lg:col-span-4 xl:col-span-4">
          <form
            onSubmit={handleGenerate}
            className="rounded-2xl border border-white/10 bg-[#0d1119] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h1 className="font-display text-lg font-bold text-white">Generate 3D Asset</h1>
              <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] text-cyan-300">
                TRELLIS PIPELINE
              </span>
            </div>

            {/* Mode Switcher */}
            <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-[#080a0f] p-1">
              {[
                { id: 'image', label: 'Image', icon: ImagePlus },
                { id: 'multi_image', label: 'Multi-View', icon: Layers },
                { id: 'text', label: 'Text-to-3D', icon: Type },
              ].map((tab) => {
                const Icon = tab.icon
                const active = mode === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setMode(tab.id)
                      setError('')
                      if (tab.id === 'image' && selectedFiles.length > 1) {
                        setSelectedFiles([selectedFiles[0]])
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                )
              })}
            </div>

            {/* Input Panel */}
            {mode === 'text' ? (
              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Describe your 3D object
                  </label>
                  <textarea
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g., A sleek matte-black mechanical camera with brass dials..."
                    className="w-full rounded-xl border border-white/10 bg-[#080a0f] p-3 text-sm text-white placeholder-slate-500 focus:border-cyan-400/60 focus:outline-none"
                  />
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
                  <span className="text-xs text-slate-300">Enhance prompt with Groq AI</span>
                  <input
                    type="checkbox"
                    checked={enhancePrompt}
                    onChange={(e) => setEnhancePrompt(e.target.checked)}
                    className="h-4 w-4 accent-cyan-400"
                  />
                </label>

                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-slate-400">Quick concepts:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SAMPLE_PROMPTS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => setPrompt(sample)}
                        className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-left text-[11px] text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragActive(true)
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragActive(false)
                    addFiles(e.dataTransfer.files)
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-7 text-center transition ${
                    dragActive
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'border-white/15 bg-[#080a0f]/70 hover:border-cyan-400/50 hover:bg-white/[0.02]'
                  }`}
                >
                  <Upload className="h-7 w-7 text-cyan-400" />
                  <p className="mt-2.5 text-sm font-medium text-slate-200">
                    {mode === 'multi_image'
                      ? 'Drop up to 4 angles (PNG / JPG)'
                      : 'Drop an object photo or click to browse'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Clean centered objects reconstruct fastest & sharpest
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    multiple={mode === 'multi_image'}
                    onChange={(e) => addFiles(e.target.files)}
                    className="hidden"
                  />
                </div>

                {localFilePreviews.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {localFilePreviews.map((item, idx) => (
                      <div
                        key={item.url}
                        className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#080a0f]"
                      >
                        <img
                          src={item.url}
                          alt={item.name}
                          className="h-24 w-full object-contain p-1.5"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            removeFile(idx)
                          }}
                          className="absolute top-1.5 right-1.5 rounded-full bg-black/75 p-1 text-slate-300 hover:text-rose-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <div className="truncate border-t border-white/5 px-2 py-1 font-mono text-[10px] text-slate-400">
                          {item.name} ({item.sizeKb} KB)
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Reconstruction Parameters */}
            <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-[#080a0f]/80 p-3">
              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] text-slate-400">
                  <SlidersHorizontal className="h-3 w-3" />
                  Texture Res
                </label>
                <select
                  value={textureSize}
                  onChange={(e) => setTextureSize(Number(e.target.value))}
                  className="w-full rounded-lg border border-white/10 bg-[#0d1119] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
                >
                  <option value={512}>512px (Fast)</option>
                  <option value={1024}>1024px (Balanced)</option>
                  <option value={2048}>2048px (High Detail)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Seed</label>
                <input
                  type="number"
                  min={0}
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0d1119] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || isRunning}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-4 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting || isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reconstructing 3D Model...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate 3D Model
                </>
              )}
            </button>
          </form>

          {/* Live Pipeline Progress Card */}
          {activeJob && (
            <div className="rounded-2xl border border-white/10 bg-[#0d1119] p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold uppercase text-slate-300">
                  Pipeline Status
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                    activeJob.status === 'completed'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : activeJob.status === 'failed'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-cyan-500/15 text-cyan-300'
                  }`}
                >
                  {activeJob.status} ({activeJob.progress}%)
                </span>
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/5">
                <div
                  className={`h-full transition-all duration-500 ${
                    activeJob.status === 'failed'
                      ? 'bg-rose-500'
                      : 'bg-gradient-to-r from-cyan-400 to-indigo-500'
                  }`}
                  style={{ width: `${activeJob.progress}%` }}
                />
              </div>

              <p className="mt-2.5 text-xs text-slate-300">{activeJob.current_step_label}</p>

              {activeJob.error_message && (
                <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {activeJob.error_message}
                </div>
              )}

              <div className="mt-4 space-y-2">
                {PIPELINE_STEPS.map((step) => {
                  const done =
                    activeJob.status === 'completed' || activeJob.progress > step.threshold
                  const current =
                    activeJob.status === step.key && activeJob.status !== 'completed'
                  return (
                    <div key={step.key} className="flex items-center gap-2.5 text-xs">
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : current ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-cyan-400" />
                      ) : (
                        <span className="h-4 w-4 shrink-0 rounded-full border border-white/15" />
                      )}
                      <span className={done || current ? 'text-slate-200' : 'text-slate-500'}>
                        {step.label}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {/* Right Interactive 3D Viewport + Inspector */}
        <section className="flex flex-col gap-4 lg:col-span-8 xl:col-span-8">
          <div className="h-[460px] lg:h-[560px]">
            <ThreeViewport
              glbUrl={glbBlobUrl}
              meshStats={activeJob?.mesh_stats}
              dimensionsCm={activeDimensions}
              loadingLabel={isRunning ? activeJob.current_step_label : ''}
            />
          </div>

          {/* Recognition, Printability & Export Bar */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Object Recognition & Dimensions Card */}
            <div className="rounded-2xl border border-white/10 bg-[#0d1119] p-5 md:col-span-7">
              <div className="flex items-start gap-4">
                {previewImgUrl && (
                  <img
                    src={previewImgUrl}
                    alt="Preprocessed foreground"
                    className="bg-cad-grid h-20 w-20 shrink-0 rounded-xl border border-white/10 object-contain p-1.5"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-display text-lg font-bold text-white">
                      {activeJob?.object_name || 'Awaiting 3D Asset'}
                    </h2>
                    {activeJob?.category && (
                      <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                        {activeJob.category}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {activeJob?.description ||
                      'Upload an image or enter a text prompt to generate an interactive 3D mesh with Groq Vision recognition and print-ready exports.'}
                  </p>

                  {activeJob?.tags?.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Tag className="h-3 w-3 text-slate-500" />
                      {activeJob.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-slate-300"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {activeJob && (
                <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-white/10 pt-4 sm:grid-cols-3">
                  <div className="rounded-xl bg-[#080a0f] p-2.5">
                    <span className="flex items-center gap-1 text-[10px] font-medium uppercase text-slate-400">
                      <Ruler className="h-3 w-3 text-cyan-400" />
                      Estimated Size
                    </span>
                    <p className="mt-1 font-mono text-xs font-semibold text-white">
                      {activeDimensions
                        ? `${activeDimensions.width} × ${activeDimensions.height} × ${activeDimensions.depth} cm`
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#080a0f] p-2.5">
                    <span className="flex items-center gap-1 text-[10px] font-medium uppercase text-slate-400">
                      <Printer className="h-3 w-3 text-emerald-400" />
                      3D Print Check
                    </span>
                    <p className="mt-1 font-mono text-xs font-semibold text-white">
                      {activeJob.mesh_stats
                        ? activeJob.mesh_stats.is_watertight
                          ? 'Watertight STL'
                          : 'Repaired Mesh'
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#080a0f] p-2.5">
                    <span className="text-[10px] font-medium uppercase text-slate-400">
                      Build Time
                    </span>
                    <p className="mt-1 font-mono text-xs font-semibold text-white">
                      {activeJob.duration_seconds ? `${activeJob.duration_seconds}s` : '—'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Export Options Card */}
            <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0d1119] p-5 md:col-span-5">
              <div>
                <h3 className="font-display text-sm font-bold text-white">Export 3D Model</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Download textured web assets or scaled, repaired STL geometry for 3D printing.
                </p>
              </div>

              <div className="mt-4 space-y-2">
                {[
                  {
                    fmt: 'glb',
                    title: 'Download .GLB',
                    subtitle: 'Textured PBR (Web / Blender / Unity)',
                    ready: activeJob?.has_glb,
                    accent: 'from-cyan-400/20 to-indigo-500/20 border-cyan-400/35 text-cyan-200',
                  },
                  {
                    fmt: 'stl',
                    title: 'Download .STL',
                    subtitle: '3D-Printable (Scaled in mm & repaired)',
                    ready: activeJob?.has_stl,
                    accent: 'from-emerald-400/15 to-teal-500/15 border-emerald-400/30 text-emerald-200',
                  },
                  {
                    fmt: 'obj',
                    title: 'Download .OBJ',
                    subtitle: 'Universal CAD / Mesh interchange',
                    ready: activeJob?.has_obj,
                    accent: 'from-white/5 to-white/5 border-white/15 text-slate-200',
                  },
                ].map((item) => {
                  const sizeKb = activeJob?.mesh_stats?.file_sizes_kb?.[item.fmt]
                  return (
                    <button
                      key={item.fmt}
                      type="button"
                      disabled={!item.ready || Boolean(downloadingFmt)}
                      onClick={() => handleDownload(item.fmt)}
                      className={`flex w-full items-center justify-between rounded-xl border bg-gradient-to-r px-3.5 py-2.5 text-left transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40 ${item.accent}`}
                    >
                      <div>
                        <p className="text-xs font-semibold">{item.title}</p>
                        <p className="text-[11px] opacity-75">{item.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        {sizeKb ? <span>{sizeKb} KB</span> : null}
                        {downloadingFmt === item.fmt ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
