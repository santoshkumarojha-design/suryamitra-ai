import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import type { PanelGrid, Sky } from '../lib/types'
import type { HouseSpec } from '../lib/roof'
import { House, Panels, UploadedModel } from './House'

export type Flows = { solar: number; load: number; charge: number; discharge: number; export: number; import: number }
export type SceneHandle = { reset: () => void; zoom: (factor: number) => void }

type Props = {
  spec: HouseSpec
  grid?: PanelGrid | null
  tilt: number
  sun: { azimuth: number; elevation: number }
  sky?: Sky
  output: number
  kwEach?: number
  flows?: Flows | null
  battery?: boolean
  modelUrl?: string | null
  still?: boolean
  autoRotate?: boolean
  wheelZoom?: boolean
  distance?: number
  shift?: number
  /** Camera height as a share of its distance. Lower shows more sky. */
  lift?: number
  handle?: Ref<SceneHandle>
}

const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1))

/** Warm light only: apricot at the horizon, pale green overhead, deep forest at night. */
function skyColors(elevation: number, sky: Sky) {
  const dayness = THREE.MathUtils.smoothstep(elevation, -6, 22)
  const dusk = THREE.MathUtils.smoothstep(elevation, -10, 3) * (1 - THREE.MathUtils.smoothstep(elevation, 8, 34))
  const grey = sky === 'clear' ? 0 : sky === 'cloudy' ? 0.6 : 0.85
  const top = mix('#12332a', '#cfe6d3', dayness).lerp(new THREE.Color('#f2c48a'), dusk * 0.45)
  const low = mix('#2b4a3c', '#fff6e2', dayness).lerp(new THREE.Color('#f9a94b'), dusk * 0.8)
  const cloud = mix('#26352e', '#d3d8d1', dayness)
  return { top: top.lerp(cloud, grey), low: low.lerp(cloud, grey * 0.8), dayness }
}

// The #include must sit on its own line or the shader does not compile.
const DOME_FRAGMENT = `
uniform vec3 top;
uniform vec3 low;
varying float h;
void main() {
  gl_FragColor = vec4(mix(low, top, smoothstep(0.0, 0.55, h)), 1.0);
  #include <colorspace_fragment>
}`

function Dome({ top, low }: { top: THREE.Color; low: THREE.Color }) {
  const uniforms = useMemo(() => ({ top: { value: new THREE.Color() }, low: { value: new THREE.Color() } }), [])
  const { scene } = useThree()
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-5 * dt)
    uniforms.top.value.lerp(top, k)
    uniforms.low.value.lerp(low, k)
    if (scene.fog) scene.fog.color.copy(uniforms.low.value)
  })
  return (
    <mesh scale={150}>
      <sphereGeometry args={[1, 32, 16]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
        uniforms={uniforms}
        vertexShader="varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }"
        fragmentShader={DOME_FRAGMENT}
      />
    </mesh>
  )
}

function softDisc(inner: string, outer: string) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  r.addColorStop(0, inner)
  r.addColorStop(1, outer)
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Sun({ dir, visible, strength }: { dir: THREE.Vector3; visible: boolean; strength: number }) {
  const halo = useMemo(() => softDisc('rgba(250,204,21,.95)', 'rgba(250,204,21,0)'), [])
  const ref = useRef<THREE.Group>(null)
  const pulse = useRef<THREE.Sprite>(null)
  // Start in place. Otherwise the glow would sweep out from the house and wash over the camera.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => void ref.current?.position.copy(dir).multiplyScalar(62), [])
  useFrame(({ clock }) => {
    ref.current?.position.lerp(dir.clone().multiplyScalar(62), 0.15)
    pulse.current?.scale.setScalar(26 + Math.sin(clock.elapsedTime * 1.2) * 1.5)
  })
  return (
    <group ref={ref} visible={visible}>
      <mesh>
        <sphereGeometry args={[2.4, 24, 16]} />
        <meshBasicMaterial color="#ffe08a" fog={false} toneMapped={false} transparent opacity={0.3 + 0.7 * strength} />
      </mesh>
      <sprite ref={pulse} scale={26}>
        <spriteMaterial map={halo} transparent opacity={0.75 * strength} depthWrite={false} fog={false} />
      </sprite>
    </group>
  )
}

/** Fixed pseudo-random spread so the garden and clouds look the same on every visit. */
const rand = (i: number) => {
  const v = Math.sin(i * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

function Clouds({ sky, tint, still }: { sky: Sky; tint: THREE.Color; still?: boolean }) {
  const map = useMemo(() => softDisc('rgba(255,255,255,.85)', 'rgba(255,255,255,0)'), [])
  const ref = useRef<THREE.Group>(null)
  const count = sky === 'clear' ? 5 : 16
  useFrame((_, dt) => {
    if (still) return
    ref.current?.children.forEach((c, i) => {
      c.position.x += dt * (0.25 + rand(i) * 0.35)
      if (c.position.x > 70) c.position.x = -70
    })
  })
  return (
    <group ref={ref}>
      {Array.from({ length: count }, (_, i) => (
        <group key={i} position={[-65 + rand(i) * 130, 22 + rand(i + 40) * 14, -55 + rand(i + 80) * 90]}>
          {Array.from({ length: 6 }, (_, j) => (
            <sprite key={j} position={[(j - 2.5) * 2.7, rand(i * 7 + j) * 1.8, rand(j + i) * 2]} scale={[7 + rand(j + i * 3) * 5, 4 + rand(j * 5 + i) * 2, 1]}>
              <spriteMaterial map={map} color={tint} transparent opacity={sky === 'clear' ? 0.55 : 0.8} depthWrite={false} fog={false} />
            </sprite>
          ))}
        </group>
      ))}
    </group>
  )
}

function Rain({ still }: { still?: boolean }) {
  const ref = useRef<THREE.LineSegments>(null)
  const N = 900
  const positions = useMemo(() => {
    const a = new Float32Array(N * 6)
    for (let i = 0; i < N; i++) {
      const x = (rand(i) - 0.5) * 50
      const y = rand(i + 1000) * 26
      const z = (rand(i + 2000) - 0.5) * 50
      a.set([x, y, z, x + 0.05, y + 0.55, z], i * 6)
    }
    return a
  }, [])
  useFrame((_, dt) => {
    const p = ref.current?.geometry.attributes.position
    if (!p || still) return
    const a = p.array as Float32Array
    for (let i = 0; i < N; i++) {
      const drop = a[i * 6 + 1] < 0 ? -26 : dt * 20
      a[i * 6 + 1] -= drop
      a[i * 6 + 4] -= drop
    }
    p.needsUpdate = true
  })
  return (
    <lineSegments ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#e8efe9" transparent opacity={0.5} />
    </lineSegments>
  )
}

function Tree({ at, s = 1, palm }: { at: [number, number, number]; s?: number; palm?: boolean }) {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = Math.sin(clock.elapsedTime * 0.7 + at[0]) * 0.012
  })
  return (
    <group ref={ref} position={at} scale={s}>
      <mesh position={[0, palm ? 2.4 : 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.2, palm ? 4.8 : 2.2, 8]} />
        <meshStandardMaterial color="#7d5a3c" roughness={1} />
      </mesh>
      {palm
        ? Array.from({ length: 9 }, (_, i) => (
            <group key={i} position={[0, 4.75, 0]} rotation-y={(i * Math.PI * 2) / 9}>
              <mesh position={[0.95, -0.1, 0]} rotation-z={-0.38 - (i % 2) * 0.25} scale={[1, 0.05, 0.24]} castShadow>
                <sphereGeometry args={[1.05, 10, 6]} />
                <meshStandardMaterial color={i % 2 ? '#3f8f5c' : '#2f7d4f'} roughness={0.9} />
              </mesh>
            </group>
          ))
        : [
            [0, 2.9, 0, 1.25],
            [0.75, 2.5, 0.35, 0.9],
            [-0.7, 2.6, -0.3, 0.95],
            [0.1, 3.6, -0.25, 0.85],
          ].map(([x, y, z, r], i) => (
            <mesh key={i} position={[x, y, z]} castShadow>
              <icosahedronGeometry args={[r, 2]} />
              <meshStandardMaterial color={['#2f7d4f', '#3f8f5c', '#286d46', '#4c9c66'][i]} roughness={1} flatShading />
            </mesh>
          ))}
    </group>
  )
}

function Garden({ l, w }: { l: number; w: number }) {
  const X = l / 2 + 4
  const Z = w / 2 + 5
  const wall = { color: '#efe2c8', roughness: 1 }
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[80, 64]} />
        <meshStandardMaterial color="#b9d3a4" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, Z + 5]} receiveShadow>
        <planeGeometry args={[150, 5]} />
        <meshStandardMaterial color="#a8a79c" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, w / 2 + 2.6]} receiveShadow>
        <planeGeometry args={[2.2, 5.2]} />
        <meshStandardMaterial color="#d8c9ac" roughness={1} />
      </mesh>
      {[
        [-(X + 1.6) / 2, Z, X - 1.6, 0.18],
        [(X + 1.6) / 2, Z, X - 1.6, 0.18],
        [-X, 0, 0.18, 2 * Z],
        [X, 0, 0.18, 2 * Z],
        [0, -Z, 2 * X, 0.18],
      ].map(([x, z, sx, sz], i) => (
        <mesh key={i} position={[x, 0.5, z]} castShadow receiveShadow>
          <boxGeometry args={[sx, 1, sz]} />
          <meshStandardMaterial {...wall} />
        </mesh>
      ))}
      <Tree at={[-X + 1.6, 0, Z - 2]} s={1.25} />
      <Tree at={[X - 1.4, 0, -Z + 1.8]} s={1.4} />
      <Tree at={[X + 4, 0, Z - 1]} palm s={1.35} />
      <Tree at={[-X - 4, 0, -2]} palm s={1.5} />
      <Tree at={[-X - 9, 0, -14]} s={1.9} />
      <Tree at={[X + 11, 0, -12]} s={1.7} />
      {Array.from({ length: 10 }, (_, i) => (
        <mesh key={i} position={[(i < 5 ? -1 : 1) * (1.9 + (i % 5) * 0.75), 0.28, w / 2 + 1.1 + (i % 2) * 0.2]} castShadow>
          <icosahedronGeometry args={[0.32, 1]} />
          <meshStandardMaterial color={i % 3 ? '#3f8f5c' : '#e58a2b'} roughness={1} />
        </mesh>
      ))}
      {/* tulsi planter in the courtyard */}
      <group position={[2.6, 0, w / 2 + 3.2]}>
        <mesh position={[0, 0.4, 0]} castShadow>
          <boxGeometry args={[0.6, 0.8, 0.6]} />
          <meshStandardMaterial color="#c9672f" roughness={1} />
        </mesh>
        <mesh position={[0, 1.1, 0]} castShadow>
          <icosahedronGeometry args={[0.36, 1]} />
          <meshStandardMaterial color="#2f7d4f" roughness={1} />
        </mesh>
      </group>
    </group>
  )
}

/** Beads travelling along a path. Their number follows the simulated power, and none are drawn at zero. */
function Flow({ path, kw, color, still }: { path: [number, number, number][]; kw: number; color: string; still?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const N = 14
  const active = kw > 0.02 ? Math.min(N, 3 + Math.ceil(kw * 2)) : 0
  const key = JSON.stringify(path)
  const curve = useMemo(() => new THREE.CatmullRomCurve3((JSON.parse(key) as number[][]).map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.1), [key])
  const o = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const m = ref.current
    if (!m) return
    for (let i = 0; i < N; i++) {
      const t = ((still ? 0 : clock.elapsedTime * 0.22) + i / Math.max(1, active)) % 1
      curve.getPointAt(t, o.position)
      o.scale.setScalar(i < active ? 0.7 + 0.5 * Math.sin(Math.PI * t) : 0.0001)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} frustumCulled={false}>
      <sphereGeometry args={[0.13, 12, 8]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </instancedMesh>
  )
}

function Equipment({ spec, flows, battery, sun, still }: { spec: HouseSpec; flows: Flows; battery?: boolean; sun: THREE.Vector3; still?: boolean }) {
  const { length: l, width: w, height: h } = spec
  const wall = l / 2
  const inverter: [number, number, number] = [wall + 0.2, 1.7, w * 0.2]
  const box: [number, number, number] = [wall + 0.45, 0.65, w * 0.2 - 1.7]
  const pole: [number, number, number] = [l / 2 + 6.5, 0, w / 2 + 7]
  const wire: [number, number, number][] = [inverter, [wall + 1, 3.4, w * 0.3], [pole[0] - 1, 5.6, pole[2] - 1], [pole[0], 6, pole[2]]]
  const local = sun.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(spec.orientation) - Math.PI)
  return (
    <group>
      <mesh position={inverter} castShadow>
        <boxGeometry args={[0.28, 0.75, 0.6]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} />
      </mesh>
      <mesh position={[inverter[0] + 0.15, inverter[1] + 0.12, inverter[2]]}>
        <boxGeometry args={[0.02, 0.18, 0.3]} />
        <meshBasicMaterial color={flows.solar > 0.02 ? '#16a35b' : '#7b827d'} />
      </mesh>
      {battery && (
        <mesh position={box} castShadow>
          <boxGeometry args={[0.55, 1.3, 0.9]} />
          <meshStandardMaterial color="#145a42" roughness={0.45} />
        </mesh>
      )}
      <mesh position={[pole[0], 3.2, pole[2]]} castShadow>
        <cylinderGeometry args={[0.12, 0.16, 6.4, 10]} />
        <meshStandardMaterial color="#8b8f88" roughness={0.8} />
      </mesh>
      <mesh position={[pole[0], 6, pole[2]]} castShadow>
        <boxGeometry args={[1.8, 0.12, 0.12]} />
        <meshStandardMaterial color="#8b8f88" roughness={0.8} />
      </mesh>
      <Flow path={[[local.x * 26, h + local.y * 26, local.z * 26], [0, h + 0.8, 0]]} kw={flows.solar} color="#facc15" still={still} />
      <Flow path={[[wall * 0.6, h + 0.8, 0], [wall + 0.3, h + 0.7, w * 0.2], inverter]} kw={flows.solar} color="#f59e0b" still={still} />
      <Flow path={[inverter, [wall + 0.7, 2.2, w * 0.42], [wall * 0.55, 1.9, w / 2 + 0.5]]} kw={Math.min(flows.load, flows.solar + flows.discharge)} color="#22b573" still={still} />
      <Flow path={wire} kw={flows.export} color="#22b573" still={still} />
      <Flow path={[...wire].reverse()} kw={flows.import} color="#d9632f" still={still} />
      {battery && <Flow path={[inverter, [wall + 0.7, 1.4, w * 0.2 - 0.8], box]} kw={flows.charge} color="#f59e0b" still={still} />}
      {battery && <Flow path={[box, [wall + 0.7, 1.4, w * 0.2 - 0.8], inverter]} kw={flows.discharge} color="#22b573" still={still} />}
    </group>
  )
}

function World(p: Props) {
  const { spec, sun, sky = 'clear', grid } = p
  const controls = useRef<Controls>(null)
  const light = useRef<THREE.DirectionalLight>(null)
  const { camera, size } = useThree()
  const el = THREE.MathUtils.degToRad(sun.elevation)
  const az = THREE.MathUtils.degToRad(sun.azimuth)
  const dir = useMemo(() => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)), [az, el])
  const { top, low, dayness } = useMemo(() => skyColors(sun.elevation, sky), [sun.elevation, sky])
  const direct = sky === 'clear' ? 1 : sky === 'cloudy' ? 0.3 : 0.1
  const up = THREE.MathUtils.smoothstep(sun.elevation, -1, 12)
  const reach = Math.max(spec.length, spec.width, spec.height)
  const span = reach + 12
  const home = useMemo(() => {
    const narrow = size.width / size.height < 0.9 ? 1.35 : 1
    const d = (p.distance ?? 1.9) * (reach + 5) * narrow
    // Stand off to the side the panels face, so the first view shows them.
    const a = THREE.MathUtils.degToRad(spec.orientation - 35)
    return new THREE.Vector3(Math.sin(a) * d * 0.82, spec.height + d * (p.lift ?? 0.32), -Math.cos(a) * d * 0.82)
  }, [reach, spec.orientation, spec.height, p.distance, p.lift, size.width, size.height])
  const target = useMemo(() => new THREE.Vector3(0, spec.height * 0.62, 0), [spec.height])

  const reset = () => {
    camera.position.copy(home)
    controls.current?.target.copy(target)
    controls.current?.update()
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reset, [home, target, camera])
  useImperativeHandle(p.handle, () => ({
    reset,
    zoom: (f) => {
      const t = controls.current?.target ?? target
      const v = camera.position.clone().sub(t)
      camera.position.copy(t).add(v.setLength(THREE.MathUtils.clamp(v.length() * f, reach * 0.8, reach * 6)))
      controls.current?.update()
    },
  }))
  useEffect(() => {
    // Slide the picture sideways to leave room for a headline.
    const cam = camera as THREE.PerspectiveCamera
    if (p.shift) cam.setViewOffset(size.width, size.height, -size.width * p.shift, 0, size.width, size.height)
    else cam.clearViewOffset()
  }, [camera, p.shift, size])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => void light.current?.position.copy(dir).multiplyScalar(45), [])
  useFrame(() => light.current?.position.lerp(dir.clone().multiplyScalar(45), 0.15))

  return (
    <>
      <fog attach="fog" args={['#fff6e2', 60, 140]} />
      <Dome top={top} low={low} />
      <Sun dir={dir} visible={sun.elevation > -4} strength={direct} />
      <hemisphereLight args={['#fff8ea', '#8fae7d', 0.4 + dayness * (1.75 + (1 - direct) * 0.5)]} />
      <directionalLight
        ref={light}
        castShadow
        color={mix('#ffb35c', '#fff4dc', sun.elevation / 35)}
        intensity={3.1 * up * direct}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      >
        <orthographicCamera attach="shadow-camera" args={[-span, span, span, -span, 1, 110]} />
      </directionalLight>
      <Clouds sky={sky} tint={mix('#5d7266', '#ffffff', dayness)} still={p.still} />
      {sky === 'rain' && <Rain still={p.still} />}
      <group rotation-y={Math.PI - THREE.MathUtils.degToRad(spec.orientation)}>
        <Garden l={spec.length} w={spec.width} />
        {p.modelUrl ? <UploadedModel url={p.modelUrl} /> : <House spec={spec} night={sun.elevation < 2} />}
        {grid && !p.modelUrl && (
          <Panels grid={grid} tilt={p.tilt} baseY={spec.height + (spec.roofType === 'flat' ? 0.12 : 0)} roof={spec} output={p.output} kwEach={p.kwEach ?? 0} still={p.still} />
        )}
        {p.flows && <Equipment spec={spec} flows={p.flows} battery={p.battery} sun={dir} still={p.still} />}
      </group>
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        enableZoom={p.wheelZoom ?? true}
        enablePan={p.wheelZoom ?? true}
        autoRotate={p.autoRotate && !p.still}
        autoRotateSpeed={0.35}
        minDistance={reach * 0.8}
        maxDistance={reach * 6}
        maxPolarAngle={Math.PI / 2 - 0.04}
      />
    </>
  )
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="grid h-full place-items-center bg-mint p-8 text-center text-forest">
        <p className="max-w-sm">The 3D view could not start. Check that hardware acceleration is on in your browser, or that the uploaded model opens elsewhere.</p>
      </div>
    )
  }
}

export default function Scene(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(true)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting))
    if (box.current) io.observe(box.current)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={box} className="h-full w-full" role="img" aria-label="3D view of a house with rooftop solar panels. Drag to turn it.">
      <Guard key={props.modelUrl ?? 'house'}>
        <Canvas shadows="percentage" dpr={[1, 1.75]} frameloop={seen ? 'always' : 'never'} camera={{ fov: 36, near: 0.5, far: 320 }}>
          <Suspense fallback={null}>
            <World {...props} />
          </Suspense>
        </Canvas>
      </Guard>
    </div>
  )
}
