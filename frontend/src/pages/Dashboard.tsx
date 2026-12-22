import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Chart, SERIES } from '../components/charts'
import { SunArc } from '../components/SunArc'
import { Empty, LinkButton, Loading, NeedsBuilding, PageHead, Panel, Problem, Stat, Tag } from '../components/ui'
import { api } from '../lib/api'
import { clock, dateTime, day, num, rupees, today } from '../lib/format'
import { useBuildings, useUser } from '../lib/session'
import { interpolate } from '../lib/sun'
import type { SolarDay, Summary } from '../lib/types'

type Dash = {
  last_30_days: Summary
  counts: { buildings: number; predictions: number; open_recommendations: number }
  latest_prediction: { predicted_kwh: number; actual_kwh: number | null; label: string | null; created_at: string } | null
  latest_health: { status: string; deviation_pct: number; is_demo: boolean; created_at: string } | null
  latest_configuration: { name: string; capacity_kw: number; panel_count: number; annual_kwh: number } | null
}

export const HEALTH: Record<string, [string, 'mint' | 'apricot' | 'alert']> = {
  normal: ['Normal', 'mint'],
  attention_required: ['Attention required', 'apricot'],
  significant_deviation: ['Significant deviation', 'alert'],
}

function SunNow() {
  const { building: b } = useBuildings()
  const { data } = useQuery({ queryKey: ['day', b?.id, today()], enabled: !!b, queryFn: () => api<SolarDay>(`/solar/day?lat=${b!.latitude}&lon=${b!.longitude}&day=${today()}`) })
  if (!data || !b) return <Loading />
  const now = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60_000) // wall clock in India
  const hour = now.getHours() + now.getMinutes() / 60
  const el = (h: number) => interpolate(data.points, h * 2, ['elevation']).elevation
  const t = (iso: string | null) => (iso ? iso.slice(11, 16) : 'None')
  return (
    <>
      <div inert><SunArc hour={Math.min(20, Math.max(4, hour))} elevationAt={el} onChange={() => {}} /></div>
      <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <p><span className="text-muted">Sunrise</span><br /><strong className="figure-num text-base">{t(data.sunrise)}</strong></p>
        <p><span className="text-muted">Now, {clock(hour)}</span><br /><strong className="figure-num text-base">{el(hour) > 0 ? `${num(el(hour))}° high` : 'Below horizon'}</strong></p>
        <p><span className="text-muted">Sunset</span><br /><strong className="figure-num text-base">{t(data.sunset)}</strong></p>
      </div>
    </>
  )
}

export default function Dashboard() {
  const { data: user } = useUser()
  const { building } = useBuildings()
  const { data, error, refetch } = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('/dashboard') })
  if (error) return <Problem error={error} retry={refetch} />
  if (!data) return <Loading />
  const { totals, daily } = data.last_30_days
  const rows = daily.map((d) => ({ ...d, date: day(d.date) }))
  return (
    <>
      <PageHead title={`Hello, ${user?.full_name.split(' ')[0]}`} action={<LinkButton to="/app/household">Record today’s energy</LinkButton>}>Your last 30 days, from the readings you entered.</PageHead>
      <NeedsBuilding>
        <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
          <Panel>
            <div className="grid grid-cols-2 gap-5 border-b border-line pb-5 md:grid-cols-4">
              <Stat label="Solar generated" value={totals.solar_generation_kwh} digits={1} unit="kWh" />
              <Stat label="Used at home" value={totals.consumption_kwh} digits={1} unit="kWh" />
              <Stat label="Sent to grid" value={totals.export_kwh} digits={1} unit="kWh" />
              <Stat label="Estimated saving" value={totals.estimated_saving} format={rupees} note={totals.estimated_saving === null && <Link className="underline" to="/app/settings">Set your tariff</Link>} />
            </div>
            <div className="pt-5">
              {rows.length ? (
                <Chart title="Generation and use" unit="kWh a day" data={rows} x="date" height={280}
                  series={[{ key: 'solar_generation_kwh', label: 'Solar', color: SERIES.solar, kind: 'bar' }, { key: 'consumption_kwh', label: 'Home use', color: SERIES.home, kind: 'bar' }]} />
              ) : (
                <Empty title="No readings yet" action={<LinkButton small to="/app/household">Add a reading</LinkButton>}>Enter a day’s meter or inverter reading to start this chart.</Empty>
              )}
            </div>
          </Panel>
          <div className="space-y-5">
            <Panel title={`Sun over ${building?.city}`}><SunNow /></Panel>
            <Panel title="Latest results">
              <dl className="divide-y divide-line">
                <div className="flex items-baseline justify-between gap-4 pb-3"><dt className="text-muted">Prediction</dt><dd className="text-right">{data.latest_prediction ? <><strong className="figure-num">{num(data.latest_prediction.predicted_kwh, 1)} kWh</strong><br /><span className="text-sm text-muted">{data.latest_prediction.label && <span className="text-amber-ink">{data.latest_prediction.label}, </span>}{dateTime(data.latest_prediction.created_at)}</span></> : <Link className="font-semibold text-leaf" to="/app/prediction">Run the first one</Link>}</dd></div>
                <div className="flex items-baseline justify-between gap-4 py-3"><dt className="text-muted">Solar health{data.latest_health?.is_demo && ' (demo)'}</dt><dd>{data.latest_health ? <Tag tone={HEALTH[data.latest_health.status][1]}>{HEALTH[data.latest_health.status][0]}</Tag> : <Link className="font-semibold text-leaf" to="/app/health">Check now</Link>}</dd></div>
                <div className="flex items-baseline justify-between gap-4 py-3"><dt className="text-muted">Saved layout</dt><dd className="text-right">{data.latest_configuration ? <><strong className="figure-num">{num(data.latest_configuration.capacity_kw, 1)} kW</strong>, {data.latest_configuration.panel_count} panels</> : <Link className="font-semibold text-leaf" to="/app/studio">Open the studio</Link>}</dd></div>
                <div className="flex items-baseline justify-between gap-4 pt-3"><dt className="text-muted">Open recommendations</dt><dd><Link className="figure-num font-bold text-leaf" to="/app/recommendations">{data.counts.open_recommendations}</Link></dd></div>
              </dl>
            </Panel>
          </div>
        </div>
      </NeedsBuilding>
    </>
  )
}
