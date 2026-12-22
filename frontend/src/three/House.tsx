import { Html, useGLTF } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { stairRoom, type HouseSpec } from '../lib/roof'
import type { PanelGrid } from '../lib/types'

const C = { wall: '#fbf4e4', band: '#e9b872', trim: '#ffffff', frame: '#6b4226', glass: '#9fb8a6', plinth: '#b9a78e', slab: '#ded8ca', leaf: '#16845b' }

function Box({ at, size, color, rough = 0.9 }: { at: [number, number, number]; size: [number, number, number]; color: string; rough?: number }) {
  return (
    <mesh position={at} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={rough} />
    </mesh>
  )
}

function Window({ at, w = 1.1, h = 1.2, turn = 0, lit }: { at: [number, number, number]; w?: number; h?: number; turn?: number; lit: boolean }) {
  return (
    <group position={at} rotation-y={turn}>
      <Box at={[0, 0, 0]} size={[w + 0.16, h + 0.16, 0.08]} color={C.trim} />
      <mesh position={[0, 0, 0.05]}>
        <boxGeometry args={[w, h, 0.04]} />
        <meshStandardMaterial color={lit ? '#ffd98a' : C.glass} emissive="#ffb84d" emissiveIntensity={lit ? 0.9 : 0} roughness={0.2} metalness={0.1} />
      </mesh>
      <Box at={[0, 0, 0.08]} size={[0.05, h, 0.03]} color={C.frame} />
      <Box at={[0, 0.1, 0.08]} size={[w, 0.05, 0.03]} color={C.frame} />
      {/* chajja: the concrete sunshade over Indian windows */}
      <Box at={[0, h / 2 + 0.2, 0.25]} size={[w + 0.5, 0.08, 0.55]} color={C.slab} />
    </group>
  )
}

function Parapet({ l, w, y }: { l: number; w: number; y: number }) {
  const h = 0.55
  const t = 0.14
  return (
    <>
      <Box at={[0, y + h / 2, w / 2 - t / 2]} size={[l, h, t]} color={C.wall} />
      <Box at={[0, y + h / 2, -w / 2 + t / 2]} size={[l, h, t]} color={C.wall} />
      <Box at={[l / 2 - t / 2, y + h / 2, 0]} size={[t, h, w - 2 * t]} color={C.wall} />
      <Box at={[-l / 2 + t / 2, y + h / 2, 0]} size={[t, h, w - 2 * t]} color={C.wall} />
      <Box at={[0, y + h + 0.03, w / 2 - t / 2]} size={[l + 0.1, 0.06, t + 0.1]} color={C.band} />
      <Box at={[0, y + h + 0.03, -w / 2 + t / 2]} size={[l + 0.1, 0.06, t + 0.1]} color={C.band} />
      <Box at={[l / 2 - t / 2, y + h + 0.03, 0]} size={[t + 0.1, 0.06, w]} color={C.band} />
      <Box at={[-l / 2 + t / 2, y + h + 0.03, 0]} size={[t + 0.1, 0.06, w]} color={C.band} />
    </>
  )
}

export function House({ spec, night }: { spec: HouseSpec; night: boolean }) {
  const { length: l, width: w, floors, height, roofType, roofTilt } = spec
  const fh = height / floors
  const room = roofType === 'flat' ? stairRoom(l, w) : null
  const bays = Math.max(1, Math.floor((l - 1) / 3))
  const sideBays = Math.max(1, Math.floor((w - 1) / 3.4))
  const rise = Math.tan(THREE.MathUtils.degToRad(roofTilt)) * w
  const wedge = useMemo(() => {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(-w / 2, rise)])
    return new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false })
  }, [l, w, rise])
  useEffect(() => () => wedge.dispose(), [wedge])

  return (
    <group>
      <Box at={[0, 0.2, 0]} size={[l + 0.5, 0.4, w + 0.5]} color={C.plinth} />
      <Box at={[0, 0.4 + height / 2 - 0.2, 0]} size={[l, height - 0.4, w]} color={C.wall} />
      {Array.from({ length: Math.min(floors, 12) }, (_, f) => {
        const y = f * fh + fh * 0.55 + 0.2
        const doorBay = Math.floor(bays / 2)
        return (
          <group key={f}>
            {f > 0 && <Box at={[0, f * fh + 0.2, 0]} size={[l + 0.24, 0.16, w + 0.24]} color={C.band} />}
            {Array.from({ length: bays }, (_, b) => {
              const x = (b - (bays - 1) / 2) * (l / bays)
              if (f === 0 && b === doorBay)
                return (
                  <group key={b} position={[x, 0.4, w / 2]}>
                    <Box at={[0, 1.05, 0.02]} size={[1.3, 2.2, 0.1]} color={C.trim} />
                    <Box at={[0, 1.02, 0.07]} size={[1.08, 2.04, 0.08]} color="#7a3f1d" rough={0.6} />
                    <Box at={[0.38, 1, 0.13]} size={[0.06, 0.2, 0.05]} color="#facc15" rough={0.3} />
                    <Box at={[0, 2.3, 0.6]} size={[2.6, 0.12, 1.3]} color={C.slab} />
                    <Box at={[-1.15, 1.1, 1.1]} size={[0.16, 2.3, 0.16]} color={C.trim} />
                    <Box at={[1.15, 1.1, 1.1]} size={[0.16, 2.3, 0.16]} color={C.trim} />
                    <Box at={[0, -0.12, 0.8]} size={[2.6, 0.2, 1.5]} color={C.plinth} />
                    <Box at={[0, -0.27, 1.75]} size={[2, 0.16, 0.5]} color={C.plinth} />
                  </group>
                )
              const balcony = f > 0 && b === doorBay && l > 5
              return (
                <group key={b}>
                  <Window at={[x, y, w / 2]} lit={night && (b + f) % 2 === 0} h={balcony ? 1.9 : 1.2} />
                  {balcony && (
                    <group position={[x, f * fh + 0.28, w / 2 + 0.6]}>
                      <Box at={[0, 0, 0]} size={[2.8, 0.12, 1.2]} color={C.slab} />
                      <Box at={[0, 0.95, 0.56]} size={[2.8, 0.06, 0.06]} color={C.frame} />
                      {Array.from({ length: 15 }, (_, i) => (
                        <Box key={i} at={[-1.36 + i * 0.194, 0.5, 0.56]} size={[0.035, 0.88, 0.035]} color={C.frame} />
                      ))}
                    </group>
                  )}
                  <Window at={[x, y, -w / 2]} turn={Math.PI} lit={night && b % 2 === 1} />
                </group>
              )
            })}
            {Array.from({ length: sideBays }, (_, b) => {
              const z = (b - (sideBays - 1) / 2) * (w / sideBays)
              return (
                <group key={`s${b}`}>
                  <Window at={[l / 2, y, z]} turn={Math.PI / 2} w={0.9} lit={night && (b + f) % 2 === 1} />
                  <Window at={[-l / 2, y, z]} turn={-Math.PI / 2} w={0.9} lit={night && (b + f) % 2 === 0} />
                </group>
              )
            })}
          </group>
        )
      })}
      {roofType === 'flat' ? (
        <>
          <Box at={[0, height + 0.02, 0]} size={[l + 0.3, 0.2, w + 0.3]} color={C.slab} />
          <Parapet l={l} w={w} y={height + 0.1} />
          {room && (
            <group position={[room.x, height + 0.12, room.y]}>
              <Box at={[0, 1.15, 0]} size={[room.width, 2.3, room.depth]} color={C.wall} />
              <Box at={[0, 2.36, 0]} size={[room.width + 0.3, 0.14, room.depth + 0.3]} color={C.band} />
              <Box at={[room.width / 2 + 0.02, 0.98, 0]} size={[0.06, 1.95, 0.85]} color="#7a3f1d" />
              {/* the rooftop water tank */}
              <mesh position={[0, 3.05, 0]} castShadow>
                <cylinderGeometry args={[0.62, 0.66, 1.2, 28]} />
                <meshStandardMaterial color="#2b2f2c" roughness={0.6} />
              </mesh>
              <mesh position={[0, 3.72, 0]} castShadow>
                <cylinderGeometry args={[0.24, 0.6, 0.18, 28]} />
                <meshStandardMaterial color="#2b2f2c" roughness={0.6} />
              </mesh>
            </group>
          )}
        </>
      ) : (
        <mesh geometry={wedge} position={[-l / 2, height, 0]} rotation-y={Math.PI / 2} scale={[-1, 1, 1]} castShadow receiveShadow>
          <meshStandardMaterial color="#b4532a" roughness={0.85} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  )
}

function panelTexture() {
  const c = document.createElement('canvas')
  c.width = 192
  c.height = 384
  const g = c.getContext('2d')!
  g.fillStyle = '#c9d1c9'
  g.fillRect(0, 0, 192, 384)
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 12; j++) {
      const f = g.createLinearGradient(0, j * 31, 32, j * 31 + 31)
      f.addColorStop(0, '#1f3a30')
      f.addColorStop(1, '#13261f')
      g.fillStyle = f
      g.fillRect(6 + i * 30.2, 6 + j * 31.1, 28.6, 29.5)
    }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

const tmp = new THREE.Object3D()

/** Panels appear one after another when the layout changes, then glow with the simulated output. */
export function Panels({ grid, tilt, baseY, roof, output, kwEach, still }: {
  grid: PanelGrid
  tilt: number
  baseY: number
  roof: HouseSpec
  output: number
  kwEach: number
  still?: boolean
}) {
  const n = grid.panels.length
  const faces = useRef<THREE.InstancedMesh>(null)
  const legs = useRef<THREE.InstancedMesh>(null)
  const material = useRef<THREE.MeshStandardMaterial>(null)
  const texture = useMemo(() => panelTexture(), [])
  const [hover, setHover] = useState<number | null>(null)
  const progress = useRef(0)
  const theta = THREE.MathUtils.degToRad(tilt)
  const flat = roof.roofType === 'flat'

  const place = (upTo: number) => {
    const m = faces.current
    const leg = legs.current
    if (!m || !leg) return
    grid.panels.forEach((p, i) => {
      const s = THREE.MathUtils.clamp(upTo * (n + 12) - i, 0, 12) / 12
      const ease = Math.max(0.0001, 1 - (1 - s) ** 3)
      // On a sloped roof the layout is measured along the slope.
      const z = flat ? p.y : p.y * Math.cos(theta)
      const y = flat ? baseY + 0.22 + (grid.slope_m / 2) * Math.sin(theta) : baseY + (roof.width / 2 - z) * Math.tan(theta) + 0.1
      tmp.position.set(p.x, y + (1 - ease) * 0.6, z)
      tmp.rotation.set(theta, 0, 0)
      tmp.scale.setScalar(ease)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
      const high = Math.max(0.05, y - baseY + (grid.slope_m / 2) * Math.sin(theta) * 0.8)
      tmp.rotation.set(0, 0, 0)
      tmp.position.set(p.x, baseY + high / 2, z - (grid.slope_m / 2) * Math.cos(theta) * 0.8)
      tmp.scale.set(grid.across_m * 0.86, flat ? high * ease : 0.0001, 0.05)
      tmp.updateMatrix()
      leg.setMatrixAt(i, tmp.matrix)
    })
    m.instanceMatrix.needsUpdate = true
    leg.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }

  useLayoutEffect(() => {
    progress.current = still ? 1 : 0
    place(progress.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, tilt, baseY, still, roof.width])

  useFrame((_, dt) => {
    if (progress.current < 1) {
      progress.current = Math.min(1, progress.current + dt / 1.6)
      place(progress.current)
    }
    if (material.current) material.current.emissiveIntensity = THREE.MathUtils.damp(material.current.emissiveIntensity, output * 0.4, 4, dt)
  })

  if (!n) return null
  const hovered = hover !== null ? grid.panels[hover] : null
  return (
    <>
      <instancedMesh
        key={`f${n}`}
        ref={faces}
        args={[undefined, undefined, n]}
        castShadow
        receiveShadow
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          setHover(e.instanceId ?? null)
        }}
        onPointerOut={() => setHover(null)}
      >
        <boxGeometry args={[grid.across_m, 0.045, grid.slope_m]} />
        <meshStandardMaterial ref={material} map={texture} roughness={0.22} metalness={0.35} emissive="#f59e0b" emissiveMap={texture} emissiveIntensity={0} />
      </instancedMesh>
      <instancedMesh key={`l${n}`} ref={legs} args={[undefined, undefined, n]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#a9b0aa" metalness={0.5} roughness={0.5} />
      </instancedMesh>
      {hovered && (
        <Html position={[hovered.x, baseY + 1.6, hovered.y]} center style={{ pointerEvents: 'none' }}>
          <div className="rounded-lg bg-white px-3 py-2 text-sm whitespace-nowrap shadow-lift">
            Panel {hover! + 1} of {n}
            <br />
            <strong className="figure-num">{Math.round(kwEach * 1000)} W</strong> simulated now
          </div>
        </Html>
      )}
    </>
  )
}

/** A GLB the user uploaded or reconstructed, centred and set on the ground. Its scale is left as supplied. */
export function UploadedModel({ url }: { url: string }) {
  const { scene } = useGLTF(url, false, false)
  const model = useMemo(() => {
    const copy = scene.clone(true)
    const box = new THREE.Box3().setFromObject(copy)
    const mid = box.getCenter(new THREE.Vector3())
    copy.position.sub(new THREE.Vector3(mid.x, box.min.y, mid.z))
    copy.traverse((o) => {
      o.castShadow = o.receiveShadow = true
    })
    return copy
  }, [scene])
  return <primitive object={model} />
}
