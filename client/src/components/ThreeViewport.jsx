import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  BoxSelect,
  Eye,
  Grid3X3,
  Loader2,
  Maximize2,
  Palette,
  RotateCw,
  Shapes,
} from 'lucide-react'

const BG_PRESETS = {
  obsidian: { label: 'Obsidian', color: 0x090c12, css: 'bg-[#090c12]' },
  slate: { label: 'Studio Slate', color: 0x161d29, css: 'bg-[#161d29]' },
  blueprint: { label: 'CAD Blue', color: 0x0b192c, css: 'bg-[#0b192c]' },
}

export function ThreeViewport({ glbUrl, meshStats, dimensionsCm, loadingLabel }) {
  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const cameraRef = useRef(null)
  const controlsRef = useRef(null)
  const modelRootRef = useRef(null)
  const gridRef = useRef(null)
  const boxHelperRef = useRef(null)
  const clayMaterialRef = useRef(null)
  const originalMaterialsRef = useRef(new WeakMap())

  const [wireframe, setWireframe] = useState(false)
  const [clayMode, setClayMode] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [showBounds, setShowBounds] = useState(false)
  const showBoundsRef = useRef(false)
  const [autoRotate, setAutoRotate] = useState(true)
  const [bgKey, setBgKey] = useState('obsidian')
  const [modelLoading, setModelLoading] = useState(false)
  const [modelError, setModelError] = useState('')

  // Initialize WebGL Scene once
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const width = container.clientWidth || 640
    const height = container.clientHeight || 480

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(BG_PRESETS.obsidian.color)
    sceneRef.current = scene

    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTexture

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 100)
    camera.position.set(2.4, 1.8, 2.8)
    cameraRef.current = camera

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.minDistance = 0.7
    controls.maxDistance = 12
    controls.autoRotate = true
    controls.autoRotateSpeed = 1.4
    controlsRef.current = controls

    // 3-Point Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.65)
    scene.add(hemiLight)

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0)
    keyLight.position.set(3.5, 5, 4)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1)
    rimLight.position.set(-4, 2.5, -3)
    scene.add(rimLight)

    const grid = new THREE.GridHelper(6, 24, 0x22d3ee, 0x1e293b)
    grid.position.y = -0.002
    scene.add(grid)
    gridRef.current = grid

    clayMaterialRef.current = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.55,
      metalness: 0.08,
    })

    // Placeholder ambient wireframe prism when no model is loaded yet
    const placeholderGroup = new THREE.Group()
    const ico = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.65, 1),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        wireframe: true,
        transparent: true,
        opacity: 0.42,
      })
    )
    ico.position.y = 0.9
    placeholderGroup.add(ico)
    scene.add(placeholderGroup)
    modelRootRef.current = placeholderGroup

    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width
        const h = entry.contentRect.height
        if (w > 0 && h > 0) {
          camera.aspect = w / h
          camera.updateProjectionMatrix()
          renderer.setSize(w, h)
        }
      }
    })
    resizeObserver.observe(container)

    return () => {
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      controls.dispose()
      envTexture.dispose()
      pmremGenerator.dispose()
      clayMaterialRef.current?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  // Load GLB when glbUrl changes
  useEffect(() => {
    const scene = sceneRef.current
    const camera = cameraRef.current
    const controls = controlsRef.current
    if (!scene || !camera || !controls || !glbUrl) return

    let cancelled = false
    setModelLoading(true)
    setModelError('')

    const loader = new GLTFLoader()
    loader.load(
      glbUrl,
      (gltf) => {
        if (cancelled) return

        // Remove previous root & bounds helper
        if (modelRootRef.current) {
          scene.remove(modelRootRef.current)
        }
        if (boxHelperRef.current) {
          scene.remove(boxHelperRef.current)
          boxHelperRef.current.dispose()
          boxHelperRef.current = null
        }

        const root = gltf.scene
        // Compute bounding box and normalize to ~1.8 studio units resting on y=0
        const rawBox = new THREE.Box3().setFromObject(root)
        const size = new THREE.Vector3()
        const center = new THREE.Vector3()
        rawBox.getSize(size)
        rawBox.getCenter(center)

        const maxAxis = Math.max(size.x, size.y, size.z, 0.001)
        const scale = 1.85 / maxAxis
        root.scale.setScalar(scale)

        const scaledBox = new THREE.Box3().setFromObject(root)
        const scaledCenter = new THREE.Vector3()
        scaledBox.getCenter(scaledCenter)
        root.position.x -= scaledCenter.x
        root.position.z -= scaledCenter.z
        root.position.y -= scaledBox.min.y

        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true
            obj.receiveShadow = true
            originalMaterialsRef.current.set(obj, obj.material)
          }
        })

        scene.add(root)
        modelRootRef.current = root

        const boxHelper = new THREE.Box3Helper(new THREE.Box3().setFromObject(root), 0x22d3ee)
        boxHelper.visible = showBoundsRef.current
        scene.add(boxHelper)
        boxHelperRef.current = boxHelper

        camera.position.set(2.3, 1.65, 2.55)
        controls.target.set(0, 0.75, 0)
        controls.update()
        setModelLoading(false)
      },
      undefined,
      (err) => {
        if (!cancelled) {
          console.error('GLTF load error:', err)
          setModelError('Could not render 3D mesh preview.')
          setModelLoading(false)
        }
      }
    )

    return () => {
      cancelled = true
    }
  }, [glbUrl])

  // Sync visual toggles
  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid
  }, [showGrid])

  useEffect(() => {
    showBoundsRef.current = showBounds
    if (boxHelperRef.current) boxHelperRef.current.visible = showBounds
  }, [showBounds])

  useEffect(() => {
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate
  }, [autoRotate])

  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(BG_PRESETS[bgKey].color)
    }
  }, [bgKey])

  useEffect(() => {
    const root = modelRootRef.current
    if (!root || !glbUrl) return

    root.traverse((obj) => {
      if (!obj.isMesh) return
      const origMat = originalMaterialsRef.current.get(obj)
      if (clayMode && clayMaterialRef.current) {
        const clonedClay = clayMaterialRef.current.clone()
        clonedClay.wireframe = wireframe
        obj.material = clonedClay
      } else if (origMat) {
        obj.material = origMat
        const mats = Array.isArray(origMat) ? origMat : [origMat]
        mats.forEach((m) => {
          if ('wireframe' in m) {
            m.wireframe = wireframe
            m.needsUpdate = true
          }
        })
      }
    })
  }, [wireframe, clayMode, glbUrl])

  function handleResetCamera() {
    if (!cameraRef.current || !controlsRef.current) return
    cameraRef.current.position.set(2.3, 1.65, 2.55)
    controlsRef.current.target.set(0, 0.75, 0)
    controlsRef.current.update()
  }

  const toggleBtn = (active) =>
    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
      active
        ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/40'
        : 'bg-[#0d111a]/85 text-slate-300 ring-1 ring-white/10 hover:bg-white/10'
    }`

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-[#090c12]">
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Top-Left Viewport Toolbar */}
      <div className="pointer-events-auto absolute top-3 left-3 flex flex-wrap items-center gap-1.5 backdrop-blur-md">
        <button type="button" onClick={() => setAutoRotate((v) => !v)} className={toggleBtn(autoRotate)}>
          <RotateCw className="h-3.5 w-3.5" />
          Spin
        </button>
        <button type="button" onClick={() => setWireframe((v) => !v)} className={toggleBtn(wireframe)}>
          <Shapes className="h-3.5 w-3.5" />
          Wireframe
        </button>
        <button type="button" onClick={() => setClayMode((v) => !v)} className={toggleBtn(clayMode)}>
          <Palette className="h-3.5 w-3.5" />
          Clay
        </button>
        <button type="button" onClick={() => setShowGrid((v) => !v)} className={toggleBtn(showGrid)}>
          <Grid3X3 className="h-3.5 w-3.5" />
          Grid
        </button>
        <button type="button" onClick={() => setShowBounds((v) => !v)} className={toggleBtn(showBounds)}>
          <BoxSelect className="h-3.5 w-3.5" />
          Bounds
        </button>
        <button type="button" onClick={handleResetCamera} className={toggleBtn(false)}>
          <Maximize2 className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>

      {/* Top-Right Studio Background Switcher */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0d111a]/85 p-1 backdrop-blur-md">
        {Object.entries(BG_PRESETS).map(([key, preset]) => (
          <button
            key={key}
            type="button"
            onClick={() => setBgKey(key)}
            title={preset.label}
            className={`h-5 w-5 rounded-md ${preset.css} transition ${
              bgKey === key ? 'ring-2 ring-cyan-400' : 'opacity-65 hover:opacity-100'
            }`}
          />
        ))}
      </div>

      {/* Bottom Telemetry Bar */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#0d111a]/85 px-3 py-1.5 font-mono text-[11px] text-slate-300 backdrop-blur-md">
          {meshStats ? (
            <>
              <span>VERTS: {meshStats.vertices?.toLocaleString()}</span>
              <span className="text-slate-600">|</span>
              <span>FACES: {meshStats.faces?.toLocaleString()}</span>
              {dimensionsCm && (
                <>
                  <span className="text-slate-600">|</span>
                  <span className="text-cyan-300">
                    {dimensionsCm.width} × {dimensionsCm.height} × {dimensionsCm.depth} cm
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="flex items-center gap-1.5 text-slate-400">
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
              Drag to orbit · Scroll to zoom · Right-drag to pan
            </span>
          )}
        </div>
      </div>

      {/* Loading / Empty Overlay */}
      {(modelLoading || loadingLabel || modelError) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#090c12]/65 backdrop-blur-[2px]">
          <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-[#0f141e]/95 px-6 py-4 text-center shadow-2xl">
            {modelError ? (
              <p className="text-sm text-rose-300">{modelError}</p>
            ) : (
              <>
                <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
                <p className="mt-2.5 text-sm font-medium text-slate-200">
                  {loadingLabel || 'Loading 3D geometry...'}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
