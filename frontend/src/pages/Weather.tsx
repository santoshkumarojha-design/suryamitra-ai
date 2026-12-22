import { useQuery } from '@tanstack/react-query'
import { useReducedMotion } from 'framer-motion'
import { lazy, Suspense, useMemo, useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { SunArc } from '../components/SunArc'
import { Button, Choice, inputClass, Loading, NeedsBuilding, Notice, PageHead, Panel, Problem, Stat, Tag } from '../components/ui'
import { api } from '../lib/api'
import { clock, compass, dateTime, today } from '../lib/format'
import { useBuildings } from '../lib/session'
import { interpolate } from '../lib/sun'
import type { Building, Sky, SolarDay } from '../lib/types'

const Scene = lazy(() => import('../three/Scene'))
type Live = {
  provider: string; fetched_at: string; stale: boolean
  current: Record<'temperature_2m' | 'relative_humidity_2m' | 'cloud_cover' | 'wind_speed_10m' | 'precipitation' | 'shortwave_radiation', number | null> & { time: string }
  hourly: { time: string[]; shortwave_radiation: (number | null)[]; precipitation_probability: (number | null)[] }
  daily: { sunrise: string[]; sunset: string[]; precipitation_probability_max: (number | null)[] }
}
const SCENES = [['clear', 'Clear sky'], ['cloudy', 'Cloudy'], ['rain', 'Rain']] as const
const TIMES = [['7.5', 'Morning'], ['12.5', 'Noon'], ['17.75', 'Evening']] as const

function LiveWeather({ b }: { b: Building }) {
  const q = useQuery({ queryKey: ['weather', b.latitude, b.longitude], queryFn: () => api<Live>(`/weather?lat=${b.latitude}&lon=${b.longitude}`), staleTime: 10 * 60_000 })
  if (q.error) return <Panel title="Live weather"><Problem error={q.error} retry={q.refetch} /><p className="mt-3 text-muted">No figures are shown, because none could be fetched. Sun positions below still work.</p></Panel>
  if (!q.data) return <Panel title="Live weather"><Loading /></Panel>
  const { current: c, hourly, daily } = q.data
  const rows = hourly.time.slice(0, 24).map((t, i) => ({ hour: t.slice(11, 16), light: hourly.shortwave_radiation[i], rain: hourly.precipitation_probability[i] }))
  return (
    <Panel title={`Live weather in ${b.city}`} action={<Tag tone={q.data.stale ? 'apricot' : 'mint'}>{q.data.stale ? 'Earlier reading' : 'Live'}</Tag>}>
      {q.data.stale && <Notice kind="warn" className="mb-4">The weather service did not answer, so this is the last reading, from {dateTime(q.data.fetched_at)}.</Notice>}
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
        <Stat label="Temperature" value={c.temperature_2m} digits={1} unit="°C" />
        <Stat label="Humidity" value={c.relative_humidity_2m} unit="%" />
        <Stat label="Cloud cover" value={c.cloud_cover} unit="%" />
        <Stat label="Wind" value={c.wind_speed_10m} digits={1} unit="km/h" />
        <Stat label="Sunlight" value={c.shortwave_radiation} unit="W/m²" />
        <Stat label="Chance of rain today" value={daily.precipitation_probability_max[0]} unit="%" />
        <div><p className="text-sm text-muted">Sunrise</p><p className="figure-num mt-1 text-2xl font-bold">{daily.sunrise[0].slice(11, 16)}</p></div>
        <div><p className="text-sm text-muted">Sunset</p><p className="figure-num mt-1 text-2xl font-bold">{daily.sunset[0].slice(11, 16)}</p></div>
      </div>
      <div className="mt-7 grid gap-8 lg:grid-cols-2">
        <Chart title="Sunlight today" unit="W/m²" note="Forecast" height={200} data={rows} x="hour" series={[{ key: 'light', label: 'Sunlight', color: SERIES.solar, kind: 'area' }]} />
        <Chart title="Chance of rain today" unit="%" note="Forecast" height={200} data={rows} x="hour" series={[{ key: 'rain', label: 'Chance of rain', color: SERIES.home, kind: 'bar' }]} />
      </div>
      <p className="mt-4 text-sm text-muted">Weather data by <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, fetched {dateTime(q.data.fetched_at)}.</p>
    </Panel>
  )
}

function SunTracker({ b }: { b: Building }) {
  const still = !!useReducedMotion()
  const [date, setDate] = useState(today())
  const [hour, setHour] = useState(12.5)
  const [sky, setSky] = useState<Sky>('clear')
  const { data, error } = useQuery({ queryKey: ['day', b.id, b.latitude, b.longitude, date, sky], enabled: !!date, queryFn: () => api<SolarDay>(`/solar/day?lat=${b.latitude}&lon=${b.longitude}&day=${date}&sky=${sky}`), placeholderData: (p) => p })
  const now = useMemo(() => data && interpolate(data.points, hour * 2, ['elevation', 'azimuth', 'ghi']), [data, hour])
  const spec = useMemo(() => ({ length: Math.min(16, b.roof_length_m), width: Math.min(13, b.roof_width_m), floors: Math.min(3, b.floors), height: Math.min(9, b.height_m), roofType: b.roof_type, roofTilt: b.roof_tilt_deg, orientation: b.roof_orientation_deg }), [b])
  return (
    <Panel title="Sun path and sky scenarios" className="mt-5" action={<Tag tone="apricot">Simulation</Tag>}>
      {error && <Problem error={error} />}
      {data && now && (
        <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
          <div className="h-80 overflow-hidden rounded-2xl lg:h-[26rem]"><Suspense fallback={<Loading />}><Scene spec={spec} tilt={0} sun={now} sky={sky} output={0} still={still} wheelZoom={false} distance={2.1} /></Suspense></div>
          <div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm font-medium">Date<input type="date" className={`${inputClass} mt-1.5`} min="1950-01-01" max="2099-12-31" value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <Button variant="plain" onClick={() => setDate(today())}>Today</Button>
            </div>
            <div className="mt-5"><SunArc hour={hour} onChange={setHour} elevationAt={(h) => interpolate(data.points, h * 2, ['elevation']).elevation} /></div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Choice label="Time" value={TIMES.find(([v]) => Number(v) === hour)?.[0] ?? null} options={TIMES} onChange={(v) => setHour(Number(v))} />
              <Choice label="Sky" value={sky} options={SCENES} onChange={setSky} />
            </div>
            <div className="mt-6 grid grid-cols-2 gap-5">
              <Stat label={`Sun height at ${clock(hour)}`} value={now.elevation} digits={1} unit="°" />
              <Stat label="Sun direction" value={now.azimuth} digits={1} unit="°" note={compass(now.azimuth)} />
              <Stat label="Sunlight in this scenario" value={now.ghi} unit="W/m²" />
              <div><p className="text-sm text-muted">Sunrise and sunset</p><p className="figure-num mt-1 text-2xl font-bold">{data.sunrise?.slice(11, 16)} – {data.sunset?.slice(11, 16)}</p></div>
            </div>
            <p className="mt-5 text-sm text-muted">Sun positions are calculated with pvlib. Cloudy and rain scenarios reduce clear-sky light by a fixed share and are not today’s weather.</p>
          </div>
        </div>
      )}
    </Panel>
  )
}

export default function Weather() {
  const { building: b } = useBuildings()
  return (
    <>
      <PageHead title="Weather and sun">Live conditions at your building, and where the sun is on any day.</PageHead>
      <NeedsBuilding>{b && <div key={b.id}><LiveWeather b={b} /><SunTracker b={b} /></div>}</NeedsBuilding>
    </>
  )
}
