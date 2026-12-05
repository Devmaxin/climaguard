import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { useEffect, useRef } from 'react'

import { cities } from '@/lib/cities'
import {
  LAND_MASK_HEIGHT,
  LAND_MASK_WIDTH,
  decodeLandMask,
  isLandCell,
} from '@/lib/globe/land-mask'
import { latLonToVector, orientationForCenter } from '@/lib/globe/projection'
import type { CityKey } from '@/lib/supabase/database.types'
import { cn } from '@/lib/utils'

type GlobeCanvasProps = {
  selectedCityKey: CityKey | null
  onSelectCity: (cityKey: CityKey) => void
  onFailure: (message: string) => void
}

const FOV = 36
const CAMERA_DISTANCE = 3.55
const CENTER_LATITUDE = 12
const CENTER_LONGITUDE = 58
const GLOBE_RADIUS = 1
const DOT_RADIUS = 1.006
const MARKER_RADIUS = 1.018

// A full revolution takes roughly 2.6 minutes: slow enough to read as ambient
// drift rather than a carousel. Idle rotation waits two seconds after the last
// direct interaction so it never fights a drag, scroll or marker selection.
const IDLE_ROTATION_RAD_PER_SECOND = 0.04
const IDLE_RESUME_DELAY_MS = 2000

// A frame can be evaluated a fraction of a millisecond before the idle
// threshold. When that happens, retry soon rather than spinning on rAF or
// stopping forever.
const IDLE_RETRY_FLOOR_MS = 250

const landVertexShader = `
  uniform float uSize;
  uniform float uScale;
  attribute vec3 aNormal;
  varying float vAlpha;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewPosition;

    vec3 normal = normalize(normalMatrix * aNormal);
    float light = smoothstep(-0.35, 0.78, dot(normal, normalize(vec3(-0.42, 0.38, 0.82))));
    float hash = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);

    vAlpha = mix(0.2, 0.92, light) * (0.78 + hash * 0.22);
    gl_PointSize = max(1.0, uSize * uScale / max(0.001, -viewPosition.z));
  }
`

const landFragmentShader = `
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    float distanceToCenter = length(gl_PointCoord - vec2(0.5));
    if (distanceToCenter > 0.5) discard;

    float edge = smoothstep(0.5, 0.16, distanceToCenter);
    gl_FragColor = vec4(uColor, edge * vAlpha);
  }
`

const atmosphereVertexShader = `
  varying vec3 vNormal;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const atmosphereFragmentShader = `
  uniform vec3 uColor;
  varying vec3 vNormal;

  void main() {
    float rim = pow(clamp(0.72 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 3.0);
    gl_FragColor = vec4(uColor, rim * 0.5);
  }
`

function createGlowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const context = canvas.getContext('2d')

  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.7)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace

  return texture
}

function buildLandDots(stride: number): { positions: Float32Array; normals: Float32Array } {
  const mask = decodeLandMask()
  const positions: number[] = []
  const normals: number[] = []

  for (let row = 0; row < LAND_MASK_HEIGHT; row += stride) {
    const latitude = 89.5 - row

    // The polar rows pack hundreds of cells into a tiny circle; skipping the
    // last few degrees avoids a bright cap without hiding any launch city.
    if (Math.abs(latitude) > 80) continue

    for (let column = 0; column < LAND_MASK_WIDTH; column += stride) {
      if (!isLandCell(mask, column, row)) continue

      const longitude = column - 179.5 + (row % 2 === 0 ? -0.22 : 0.22)
      const point = latLonToVector(latitude, longitude, DOT_RADIUS)
      const length = Math.hypot(point.x, point.y, point.z)

      positions.push(point.x, point.y, point.z)
      normals.push(point.x / length, point.y / length, point.z / length)
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
  }
}

function createStarGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  let seed = 20260317

  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }

  for (let index = 0; index < 70; index += 1) {
    positions.push((random() - 0.5) * 12, (random() - 0.5) * 12, -9)
  }

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))

  return geometry
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

/**
 * The landing-page globe. It shows only the three launch cities on a dotted
 * Earth: no weather particles, hazard overlays or invented activity. Rendering
 * stops whenever the canvas leaves the viewport.
 */
function GlobeCanvas({
  selectedCityKey,
  onSelectCity,
  onFailure,
}: GlobeCanvasProps) {
  const frameRef = useRef<HTMLDivElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const labelRefs = useRef<Array<HTMLSpanElement | null>>([])
  const selectCityRef = useRef<(cityKey: CityKey | null) => void>(() => {})
  const selectedCityRef = useRef<CityKey | null>(selectedCityKey)
  const onFailureRef = useRef(onFailure)
  const onSelectCityRef = useRef(onSelectCity)

  useEffect(() => {
    onFailureRef.current = onFailure
  }, [onFailure])

  useEffect(() => {
    onSelectCityRef.current = onSelectCity
  }, [onSelectCity])

  useEffect(() => {
    const frame = frameRef.current
    const host = hostRef.current

    if (!frame || !host) return

    let disposed = false
    let renderer: WebGLRenderer

    try {
      renderer = new WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
      })
    } catch {
      onFailureRef.current('The globe could not start in this browser, so a static view is shown.')
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = SRGBColorSpace
    renderer.domElement.className = 'block size-full'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    host.appendChild(renderer.domElement)

    const scene = new Scene()
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 50)
    camera.position.set(0, 0, CAMERA_DISTANCE)
    camera.lookAt(0, 0, 0)

    const globe = new Group()
    globe.rotation.order = 'YXZ'
    scene.add(globe)

    const initialOrientation = orientationForCenter(CENTER_LATITUDE, CENTER_LONGITUDE)
    let currentYaw = initialOrientation.yaw
    let currentPitch = initialOrientation.pitch
    let dragYaw = 0
    let dragPitch = 0
    let scrollProgress = 0

    globe.rotation.y = currentYaw
    globe.rotation.x = currentPitch

    const oceanGeometry = new SphereGeometry(GLOBE_RADIUS, 96, 64)
    const oceanMaterial = new MeshStandardMaterial({
      color: 0x0a1e30,
      roughness: 0.84,
      metalness: 0.12,
      emissive: 0x02101a,
      emissiveIntensity: 0.7,
    })
    globe.add(new Mesh(oceanGeometry, oceanMaterial))

    const dotGeometry = new BufferGeometry()
    const dots = buildLandDots(window.innerWidth < 640 ? 2 : 1)
    dotGeometry.setAttribute('position', new Float32BufferAttribute(dots.positions, 3))
    dotGeometry.setAttribute('aNormal', new Float32BufferAttribute(dots.normals, 3))

    const dotMaterial = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(0x74d8e6) },
        uSize: { value: 0.011 },
        uScale: { value: 1 },
      },
      vertexShader: landVertexShader,
      fragmentShader: landFragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
    })
    globe.add(new Points(dotGeometry, dotMaterial))

    const atmosphereGeometry = new SphereGeometry(1.12, 64, 48)
    const atmosphereMaterial = new ShaderMaterial({
      uniforms: { uColor: { value: new Color(0x35c6d9) } },
      vertexShader: atmosphereVertexShader,
      fragmentShader: atmosphereFragmentShader,
      transparent: true,
      depthWrite: false,
      side: BackSide,
      blending: AdditiveBlending,
    })
    globe.add(new Mesh(atmosphereGeometry, atmosphereMaterial))

    scene.add(new AmbientLight(0x3e6f8c, 0.9))
    const sunlight = new DirectionalLight(0xcdeeff, 1.7)
    sunlight.position.set(-2.5, 2.2, 3.5)
    scene.add(sunlight)

    const glowTexture = createGlowTexture()
    const markerPositions: Vector3[] = []
    const markerCores: Mesh[] = []
    const markerHalos: Sprite[] = []

    for (const city of cities) {
      const point = latLonToVector(city.latitude, city.longitude, MARKER_RADIUS)
      const position = new Vector3(point.x, point.y, point.z)
      markerPositions.push(position)

      const core = new Mesh(
        new SphereGeometry(0.0125, 12, 12),
        new MeshBasicMaterial({ color: 0xd9fbff }),
      )
      core.position.copy(position)

      const halo = new Sprite(
        new SpriteMaterial({
          map: glowTexture,
          color: 0x74d8e6,
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      )
      halo.position.copy(position)
      halo.scale.setScalar(0.095)

      markerCores.push(core)
      markerHalos.push(halo)
      globe.add(core, halo)
    }

    const starGeometry = createStarGeometry()
    const starMaterial = new PointsMaterial({
      color: 0xa7c4d6,
      size: 1.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    })
    scene.add(new Points(starGeometry, starMaterial))

    const size = { width: 0, height: 0 }
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = reducedQuery.matches
    let visible = false
    let frameRequested = false
    let animationFrame = 0
    let lastTime = performance.now()
    let dragging = false
    let pointerX = 0
    let pointerY = 0
    let movedDistance = 0
    const markerScreens = cities.map(() => ({ x: 0, y: 0, visible: false }))

    let idleYaw = 0
    // There has been no direct interaction yet, so the globe may drift as soon
    // as it is visible instead of waiting two seconds after mount.
    let lastInteractionAt = performance.now() - IDLE_RESUME_DELAY_MS
    let idleResumeTimer: number | null = null

    const clearIdleResume = () => {
      if (idleResumeTimer !== null) {
        window.clearTimeout(idleResumeTimer)
        idleResumeTimer = null
      }
    }

    const noteInteraction = (now = performance.now()) => {
      lastInteractionAt = now
      clearIdleResume()
    }

    const isIdle = (now: number) =>
      !dragging &&
      !reducedMotion &&
      visible &&
      now - lastInteractionAt >= IDLE_RESUME_DELAY_MS

    const updateLabels = () => {
      const halfWidth = size.width / 2
      const halfHeight = size.height / 2

      globe.updateMatrixWorld()

      markerPositions.forEach((local, index) => {
        const world = local.clone().applyMatrix4(globe.matrixWorld)
        const projected = world.clone().project(camera)
        const facing = world.z > 0.06

        const x = clamp(projected.x * halfWidth + halfWidth, 12, size.width - 12)
        const y = clamp(-projected.y * halfHeight + halfHeight, 12, size.height - 12)
        const onLeft = x > size.width * 0.68

        markerScreens[index] = { x, y, visible: facing }

        const label = labelRefs.current[index]
        if (!label) return

        label.style.left = `${x}px`
        label.style.top = `${y}px`
        label.style.transform = onLeft
          ? 'translate(calc(-100% - 12px), -50%)'
          : 'translate(12px, -50%)'

        const nextOpacity = facing ? '1' : '0'
        if (label.style.opacity !== nextOpacity) {
          label.style.opacity = nextOpacity
        }
      })
    }

    const targetAngles = () =>
      selectedCityRef.current
        ? {
            yaw: initialOrientation.yaw + dragYaw + idleYaw,
            pitch: initialOrientation.pitch + dragPitch,
          }
        : {
            yaw: initialOrientation.yaw + scrollProgress * 0.55 + dragYaw + idleYaw,
            pitch: initialOrientation.pitch + scrollProgress * 0.07 + dragPitch,
          }

    const renderFrame = (deltaMs = 16) => {
      if (size.width === 0 || size.height === 0) return

      const target = targetAngles()
      const targetYaw = target.yaw
      const targetPitch = target.pitch

      if (reducedMotion) {
        currentYaw = targetYaw
        currentPitch = targetPitch
      } else {
        const smoothing = 1 - Math.exp((-10 * deltaMs) / 1000)
        currentYaw += (targetYaw - currentYaw) * smoothing
        currentPitch += (targetPitch - currentPitch) * smoothing
      }

      globe.rotation.y = currentYaw
      globe.rotation.x = currentPitch
      globe.updateMatrixWorld()

      updateLabels()
      renderer.render(scene, camera)
    }

    const schedule = () => {
      if (disposed || !visible || reducedMotion || frameRequested) return

      frameRequested = true
      animationFrame = requestAnimationFrame(tick)
    }

    const stop = () => {
      frameRequested = false
      cancelAnimationFrame(animationFrame)
      clearIdleResume()
    }

    const scheduleIdleResume = () => {
      clearIdleResume()

      if (disposed || !visible || reducedMotion || dragging) return

      const remaining = IDLE_RESUME_DELAY_MS - (performance.now() - lastInteractionAt)

      // Never schedule a zero-delay retry: a frame that lands just before the
      // threshold would otherwise re-arm instantly and burn frames. A small
      // floor is imperceptible and guarantees the clock advances past it.
      idleResumeTimer = window.setTimeout(() => {
        idleResumeTimer = null
        if (disposed || !visible || reducedMotion || dragging) return
        schedule()
      }, Math.max(remaining, IDLE_RETRY_FLOOR_MS))
    }

    const start = () => {
      if (reducedMotion) {
        renderFrame()
        return
      }

      lastTime = performance.now()

      if (isIdle(lastTime)) {
        schedule()
      } else {
        scheduleIdleResume()
      }
    }

    // While idle the loop runs continuously at the idle speed. During a drag,
    // scroll or the two-second pause it stops as soon as the camera settles,
    // so no frames are spent when nothing is moving.
    const tick = (now: number) => {
      frameRequested = false
      if (disposed || !visible) return

      const delta = Math.min(64, Math.max(0, now - lastTime))
      lastTime = now

      const idle = isIdle(now)
      if (idle) {
        idleYaw += IDLE_ROTATION_RAD_PER_SECOND * (delta / 1000)
      }

      renderFrame(delta)

      const target = targetAngles()
      const cameraMoving =
        Math.abs(currentYaw - target.yaw) > 0.0001 ||
        Math.abs(currentPitch - target.pitch) > 0.0001

      if (idle || cameraMoving) {
        schedule()
      } else {
        // The camera has settled but the idle threshold was not met on this
        // frame. Rearm instead of stopping forever: a resume timeout racing an
        // already-queued frame is exactly how the old loop died.
        scheduleIdleResume()
      }
    }

    const resize = () => {
      const bounds = frame.getBoundingClientRect()
      if (bounds.width === 0 || bounds.height === 0) return

      size.width = bounds.width
      size.height = bounds.height
      renderer.setSize(bounds.width, bounds.height, false)
      camera.aspect = bounds.width / bounds.height
      camera.updateProjectionMatrix()
      dotMaterial.uniforms.uScale.value =
        renderer.domElement.height /
        (2 * Math.tan((FOV * Math.PI) / 360))

      // Always draw the first frame. It gives the canvas and labels content
      // before the intersection observer has had a chance to fire, and keeps
      // a resized-but-offscreen globe coherent.
      renderFrame()
    }

    const readScroll = () => {
      const bounds = frame.getBoundingClientRect()
      const travel = Math.max(bounds.height, 1)
      scrollProgress = clamp(-bounds.top / travel, 0, 1)
    }

    const onScroll = () => {
      readScroll()
      if (!visible) return

      noteInteraction()

      if (reducedMotion) {
        renderFrame()
      } else {
        schedule()
        scheduleIdleResume()
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return

      noteInteraction()
      dragging = true
      movedDistance = 0
      pointerX = event.clientX
      pointerY = event.clientY
      try {
        frame.setPointerCapture(event.pointerId)
      } catch {
        // Synthetic pointer events have no active pointer to capture.
      }
      frame.classList.add('cursor-grabbing')
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return

      noteInteraction()

      const deltaX = event.clientX - pointerX
      const deltaY = event.clientY - pointerY
      pointerX = event.clientX
      pointerY = event.clientY
      movedDistance += Math.abs(deltaX) + Math.abs(deltaY)

      dragYaw += deltaX * 0.006
      dragPitch = clamp(dragPitch + deltaY * 0.004, -0.55, 0.55)

      if (reducedMotion) {
        renderFrame()
      } else {
        schedule()
      }
    }

    const pickMarker = (event: PointerEvent) => {
      const bounds = frame.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top

      let bestIndex = -1
      let bestDistance = 30

      markerScreens.forEach((marker, index) => {
        if (!marker.visible) return

        const distance = Math.hypot(marker.x - x, marker.y - y)
        if (distance < bestDistance) {
          bestDistance = distance
          bestIndex = index
        }
      })

      if (bestIndex >= 0) {
        onSelectCityRef.current(cities[bestIndex].key)
      }
    }

    const endDrag = (event: PointerEvent) => {
      if (!dragging) return

      dragging = false
      frame.classList.remove('cursor-grabbing')

      if (frame.hasPointerCapture(event.pointerId)) {
        frame.releasePointerCapture(event.pointerId)
      }

      if (event.type === 'pointerup' && movedDistance < 6) {
        pickMarker(event)
      }

      noteInteraction()
      scheduleIdleResume()
    }

    const onReducedMotionChange = () => {
      reducedMotion = reducedQuery.matches

      if (reducedMotion) {
        stop()
        renderFrame()
      } else {
        start()
      }
    }

    // RequestAnimationFrame already pauses in a hidden tab, but stopping the
    // loop explicitly also clears the idle timer so no work is queued while the
    // tab is in the background. Resuming re-evaluates visibility first.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop()
        return
      }

      if (visible) start()
    }

    selectCityRef.current = (cityKey) => {
      cities.forEach((city, index) => {
        const selected = city.key === cityKey
        const core = markerCores[index]
        const halo = markerHalos[index]

        if (core) {
          const material = core.material as MeshBasicMaterial
          material.color.setHex(selected ? 0xffffff : 0xd9fbff)
          core.scale.setScalar(selected ? 1.5 : 1)
        }

        if (halo) {
          const material = halo.material as SpriteMaterial
          material.color.setHex(selected ? 0x9ff3ff : 0x74d8e6)
          material.opacity = selected ? 0.95 : 0.6
          halo.scale.setScalar(selected ? 0.145 : 0.095)
        }
      })

      const city = cities.find((entry) => entry.key === cityKey)

      if (city) {
        // Centre the chosen city from the canonical orientation, discarding
        // any idle drift accumulated before the selection.
        idleYaw = 0
        const orientation = orientationForCenter(city.latitude, city.longitude)
        dragYaw = wrapAngle(orientation.yaw - initialOrientation.yaw)
        dragPitch = clamp(orientation.pitch - initialOrientation.pitch, -0.55, 0.55)
      }

      noteInteraction()

      if (reducedMotion) {
        renderFrame()
      } else {
        lastTime = performance.now()
        schedule()
        scheduleIdleResume()
      }
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry?.isIntersecting ?? false

        if (visible) {
          start()
        } else {
          stop()
        }
      },
      { threshold: 0 },
    )

    const resizeObserver = new ResizeObserver(resize)

    const onContextLost = (event: Event) => {
      event.preventDefault()
      onFailureRef.current(
        'The globe lost its graphics context, so a static view is shown.',
      )
    }
    renderer.domElement.addEventListener('webglcontextlost', onContextLost)

    frame.addEventListener('pointerdown', onPointerDown)
    frame.addEventListener('pointermove', onPointerMove)
    frame.addEventListener('pointerup', endDrag)
    frame.addEventListener('pointercancel', endDrag)
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)
    reducedQuery.addEventListener('change', onReducedMotionChange)

    resize()
    readScroll()
    selectCityRef.current(selectedCityRef.current)
    observer.observe(frame)
    resizeObserver.observe(frame)

    return () => {
      disposed = true
      stop()
      observer.disconnect()
      resizeObserver.disconnect()
      reducedQuery.removeEventListener('change', onReducedMotionChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      frame.removeEventListener('pointerdown', onPointerDown)
      frame.removeEventListener('pointermove', onPointerMove)
      frame.removeEventListener('pointerup', endDrag)
      frame.removeEventListener('pointercancel', endDrag)
      window.removeEventListener('scroll', onScroll)

      globe.traverse((object) => {
        if (object instanceof Mesh || object instanceof Points || object instanceof Sprite) {
          object.geometry?.dispose()

          const materials = Array.isArray(object.material) ? object.material : [object.material]
          materials.forEach((material) => material?.dispose())
        }
      })

      glowTexture.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  useEffect(() => {
    selectedCityRef.current = selectedCityKey
    selectCityRef.current(selectedCityKey)
  }, [selectedCityKey])

  return (
    <div ref={frameRef} className="absolute inset-0 cursor-grab touch-pan-y select-none">
      <div ref={hostRef} className="absolute inset-0" aria-hidden="true" />

      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {cities.map((city, index) => (
          <span
            key={city.key}
            ref={(element) => {
              labelRefs.current[index] = element
            }}
            className={cn(
              'absolute whitespace-nowrap rounded-full border px-2 py-1 text-[0.58rem] font-medium uppercase tracking-[0.14em] opacity-0 backdrop-blur-sm transition-opacity duration-300 motion-reduce:transition-none',
              selectedCityKey === city.key
                ? 'border-cyan/50 bg-cyan/10 text-foreground'
                : 'border-hairline bg-surface-strong/80 text-fog',
            )}
          >
            {city.name}
          </span>
        ))}
      </div>
    </div>
  )
}

export { GlobeCanvas }
