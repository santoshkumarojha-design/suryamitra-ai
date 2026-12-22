import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useReducedMotion } from 'framer-motion'
import { Maximize2, Minimize2, Pause, Play, RotateCcw } from 'lucide-react'
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { SunArc } from '../components/SunArc'
import { Assumptions, Button, Choice, cx, inputClass, Loading, NeedsBuilding, Notice, PageHead, Panel, Problem, Slider, Stat } from '../components/ui'
import { api } from '../lib/api'
import { clock, compass, num } from '../lib/format'
import { useBuildings, useSettings } from '../lib/session'
import { interpolate } from '../lib/sun'
import type { Building, FlowResult, LayoutInput, LayoutResult, Sky, SolarDay } from '../lib/types'
import { stairRoom, type HouseSpec } from '../lib/roof'
import type { SceneHandle } from '../three/Scene'

const Scene = lazy(() => import('../three/Scene'))

const SEASONS = [['winter', 'Winter'], ['summer', 'Summer'], ['monsoon', 'Monsoon'], ['autumn', 'Post-monsoon']] as const
const DATES = { winter: '2026-12-21', summer: '2026-05-15', monsoon: '2026-07-21', autumn: '2026-10-20' }
const SKIES = [['clear', 'Clear'], ['cloudy', 'Cloudy'], ['rain', 'Rain']] as const
const PARTS = [['8', 'Morning'], ['14', 'Afternoon'], ['17.5', 'Evening']] as const

export const layoutFor = (b: Building): LayoutInput => ({
  latitude: b.latitude, longitude: b.longitude, roof_length_m: b.roof_length_m, roof_width_m: b.roof_width_m, roof_area_m2: b.roof_area_m2,
  roof_type: b.roof_type, roof_orientation_deg: b.roof_orientation_deg, roof_tilt_deg: b.roof_tilt_deg,
})

function StudioFor({ b }: { b: Building }) {
  const qc = useQueryClient()
  const prefs = useSettings()
  const still = !!useReducedMotion() || !!prefs.data?.reduce_motion
  const [watts, setWatts] = useState(550)
  const [tilt, setTilt] = useState(15)
  const [spacing, setSpacing] = useState(0.05)
  const [setback, setSetback] = useState(0.5)
  const [limit, setLimit] = useState<number | null>(null)
  const [use, setUse] = useState(14)
  const [battery, setBattery] = useState(5)
  const [season, setSeason] = useState<keyof typeof DATES>('winter')
  const [sky, setSky] = useState<Sky>('clear')
  const [hour, setHour] = useState(11)
  const [playing, setPlaying] = useState(false)
  const [model, setModel] = useState<'preview' | 'uploaded'>(b.has_model ? 'uploaded' : 'preview')
  const [name, setName] = useState('')
  const [full, setFull] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const scene = useRef<SceneHandle>(null)

  const room = b.roof_type === 'flat' ? stairRoom(b.roof_length_m, b.roof_width_m) : null
  const inputs: LayoutInput = {
    ...layoutFor(b), panel_watts: watts, panel_tilt_deg: tilt, panel_spacing_m: spacing, edge_setback_m: setback, max_panels: limit, obstructions: room ? [room] : [],
  }
  const wanted = useDeferredValue(JSON.stringify(inputs))
  const plan = useQuery({ queryKey: ['layout', wanted], queryFn: () => api<LayoutResult>('/solar/optimise', 'POST', JSON.parse(wanted)), placeholderData: (p) => p })
  const r = plan.data
  const kw = r?.capacity_kw ?? 0
  const date = DATES[season]
  const day = useQuery({
    queryKey: ['day', b.id, b.latitude, b.longitude, date, kw, r?.tilt_deg, r?.azimuth_deg, sky], enabled: !!r,
    queryFn: () => api<SolarDay>(`/solar/day?lat=${b.latitude}&lon=${b.longitude}&day=${date}&capacity_kw=${kw}&tilt=${r!.tilt_deg}&azimuth=${r!.azimuth_deg}&sky=${sky}`),
    placeholderData: (p) => p,
  })
  const flow = useQuery({
    queryKey: ['flow', b.id, date, kw, r?.tilt_deg, r?.azimuth_deg, sky, use, battery], enabled: !!r,
    queryFn: () => api<FlowResult>('/energy/simulate', 'POST', { latitude: b.latitude, longitude: b.longitude, day: date, sky, capacity_kw: kw, tilt_deg: r!.tilt_deg, azimuth_deg: r!.azimuth_deg, daily_consumption_kwh: use, battery_kwh: battery }),
    placeholderData: (p) => p,
  })
  const save = useMutation({
    mutationFn: () => api(`/buildings/${b.id}/panel-configurations`, 'POST', { name: name.trim() || `${num(kw, 1)} kW layout`, inputs }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['configs'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); setName('') },
  })

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => setHour((h) => (h >= 19.5 ? 5 : h + 0.05)), 60)
    return () => clearInterval(id)
  }, [playing])
  useEffect(() => {
    const f = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])

  const now = useMemo(() => (day.data ? interpolate(day.data.points, hour * 2, ['elevation', 'azimuth', 'poa', 'kw']) : null), [day.data, hour])
  const spec: HouseSpec = useMemo(() => ({
    length: b.roof_length_m, width: b.roof_type === 'sloped' ? b.roof_width_m * Math.cos((b.roof_tilt_deg * Math.PI) / 180) : b.roof_width_m,
    floors: b.floors, height: b.height_m, roofType: b.roof_type, roofTilt: b.roof_tilt_deg, orientation: b.roof_orientation_deg,
  }), [b])
  const h = flow.data?.hours[Math.min(23, Math.floor(hour))]
  const error = plan.error ?? day.error ?? flow.error
  const above = !!now && now.elevation > 0

  return (
    <div className="grid gap-5 xl:grid-cols-[17.5rem_1fr_16rem]">
      <Panel title="Layout" className="order-2 self-start xl:order-1">
        <p className="text-sm text-muted">{b.name}: {num(b.roof_length_m, 1)} × {num(b.roof_width_m, 1)} m {b.roof_type} roof, facing {compass(b.roof_orientation_deg)}{b.roof_type === 'sloped' && `, tilted ${b.roof_tilt_deg}°`}.</p>
        <div className="mt-5 space-y-5">
          <Slider label="Panel power" unit=" W" min={300} max={700} step={10} value={watts} onChange={setWatts} />
          {b.roof_type === 'flat' && <Slider label="Panel tilt" unit="°" min={0} max={40} value={tilt} onChange={setTilt} />}
          <Slider label="Gap between panels" unit=" m" min={0} max={0.5} step={0.01} value={spacing} onChange={setSpacing} />
          <Slider label="Clear edge" unit=" m" min={0} max={2} step={0.1} value={setback} onChange={setSetback} />
          {r && r.panels_that_fit > 1 && <Slider label="Panels to install" min={1} max={r.panels_that_fit} value={r.panel_count} onChange={(v) => setLimit(v >= r.panels_that_fit ? null : v)} />}
          <Slider label="Home uses each day" unit=" kWh" min={2} max={80} value={use} onChange={setUse} />
          <Slider label="Battery" unit=" kWh" min={0} max={30} value={battery} onChange={setBattery} />
        </div>
        <div className="mt-6 border-t border-line pt-5">
          <label className="text-sm font-medium">Layout name<input className={cx(inputClass, 'mt-1.5')} maxLength={80} value={name} placeholder={`${num(kw, 1)} kW layout`} onChange={(e) => setName(e.target.value)} /></label>
          <Button className="mt-3 w-full" busy={save.isPending} disabled={!r?.panel_count} onClick={() => save.mutate()}>Save layout</Button>
          {save.isSuccess && <Notice kind="ok" className="mt-3">Layout saved.</Notice>}
          {save.error && <div className="mt-3"><Problem error={save.error} /></div>}
        </div>
      </Panel>

      <div className="order-1 min-w-0 xl:order-2">
        <div ref={stage} className="overflow-hidden rounded-panel border border-line bg-white shadow-lift">
          <div className={cx('relative', full ? 'h-[calc(100vh-14rem)]' : 'h-[26rem] sm:h-[34rem]')}>
            {now && r ? (
              <Suspense fallback={<div className="p-6"><Loading label="Building the scene" /></div>}>
                <Scene spec={spec} grid={r.layout} tilt={r.tilt_deg} sun={now} sky={sky} output={kw ? Math.min(1, now.kw / kw) : 0} kwEach={r.panel_count ? now.kw / r.panel_count : 0}
                  flows={h ? { ...h, solar: now.kw } : null} battery={battery > 0} still={still} handle={scene}
                  modelUrl={model === 'uploaded' && b.has_model ? `/api/buildings/${b.id}/model?v=${b.model_version}` : null} />
              </Suspense>
            ) : <div className="p-6">{error ? <Problem error={error} /> : <Loading label="Building the scene" />}</div>}
            <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2">
              {b.has_model && <Choice label="Model" value={model} onChange={setModel} options={[['uploaded', 'Your model'], ['preview', 'Preview']]} />}
              <span className="rounded-lg bg-white/92 px-3 py-1.5 text-sm">{model === 'uploaded' && b.has_model ? 'Your GLB, shown as supplied' : 'Illustration from your dimensions, not a survey'}</span>
            </div>
            <div className="absolute top-3 right-3 flex gap-2">
              {([['Reset camera', RotateCcw, () => scene.current?.reset()], [full ? 'Leave full screen' : 'Full screen', full ? Minimize2 : Maximize2, () => (full ? document.exitFullscreen() : stage.current?.requestFullscreen())]] as const).map(([label, Icon, run]) => (
                <button key={label} type="button" title={label} aria-label={label} onClick={run} className="grid size-10 place-items-center rounded-lg bg-white/92 text-forest hover:bg-white"><Icon size={18} /></button>
              ))}
            </div>
          </div>
          <div className="border-t border-line p-4 sm:px-6">
            {day.data && <SunArc hour={hour} onChange={(v) => { setPlaying(false); setHour(v) }} elevationAt={(x) => interpolate(day.data!.points, x * 2, ['elevation']).elevation} />}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
              <Button small variant="plain" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{playing ? 'Pause' : 'Play the day'}</Button>
              <strong className="figure-num w-12">{clock(hour)}</strong>
              <Choice label="Time of day" value={PARTS.find(([v]) => Number(v) === hour)?.[0] ?? null} options={PARTS} onChange={(v) => { setPlaying(false); setHour(Number(v)) }} />
              <Choice label="Season" value={season} options={SEASONS} onChange={setSeason} />
              <Choice label="Sky" value={sky} options={SKIES} onChange={setSky} />
            </div>
          </div>
        </div>
        {h && (
          <Panel className="mt-5" title={`Energy flow, ${clock(Math.floor(hour))} to ${clock(Math.floor(hour) + 1)}`}>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <li><Stat label="Panels to inverter" value={h.solar} digits={2} unit="kW" /></li>
              <li><Stat label="Into the house" value={h.load} digits={2} unit="kW" /></li>
              <li><Stat label={h.discharge > 0 ? 'Battery to house' : 'Into the battery'} value={h.discharge > 0 ? h.discharge : h.charge} digits={2} unit="kW" note={h.soc_pct !== null && `${num(h.soc_pct)}% charged`} /></li>
              <li><Stat label={h.import > 0 ? 'Grid to house' : 'Out to the grid'} value={h.import > 0 ? h.import : h.export} digits={2} unit="kW" /></li>
            </ul>
            <p className="mt-4 text-sm text-muted">Simulated hourly averages for the season and sky you chose. Not live readings.</p>
          </Panel>
        )}
        {error && r && <div className="mt-5"><Problem error={error} /></div>}
      </div>

      <Panel title="Simulated" className="order-3 self-start">
        {r && now ? (
          <div className="grid grid-cols-2 gap-5 xl:grid-cols-1">
            <Stat label="Solar capacity" value={kw} digits={2} unit="kW" />
            <Stat label="Panels" value={r.panel_count} />
            <Stat label="Generation now" value={now.kw} digits={2} unit="kW" />
            <Stat label="This day" value={day.data?.total_kwh} digits={1} unit="kWh" />
            <Stat label="Estimated year" value={r.annual_kwh} unit="kWh" />
            <Stat label="Sun height" value={now.elevation} digits={0} unit="°" note={!above && 'Below the horizon'} />
            <Stat label="Sun direction" value={now.azimuth} unit="°" note={compass(now.azimuth)} />
            <Stat label="Light on the panels" value={now.poa} unit="W/m²" />
            <Stat label="Roof covered" value={r.roof_utilisation_pct} unit="%" />
          </div>
        ) : <Loading />}
        {r && <div className="mt-6"><Assumptions items={r.assumptions} /></div>}
      </Panel>
    </div>
  )
}

export default function Studio() {
  const { building: b } = useBuildings()
  return (
    <>
      <PageHead title="3D solar twin">Drag the house to turn it, scroll to zoom, and move the sun along its path.</PageHead>
      <NeedsBuilding>{b && <StudioFor key={b.id} b={b} />}</NeedsBuilding>
    </>
  )
}
