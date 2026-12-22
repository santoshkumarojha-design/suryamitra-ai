import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { Records } from '../components/Records'
import type { FieldSpec } from '../components/SchemaForm'
import { Assumptions, Choice, NeedsBuilding, PageHead, Panel, Problem, Slider, Stat, Tag } from '../components/ui'
import { api } from '../lib/api'
import { clock, day, num, rupees, today } from '../lib/format'
import { useBuildings, useSettings } from '../lib/session'
import type { Building, FlowResult, Sky } from '../lib/types'

type Bat = { record_date: string; charge_kwh: number; discharge_kwh: number; state_of_charge_pct: number | null }
type Grid = { record_date: string; direction: 'import' | 'export'; energy_kwh: number; rate_per_kwh: number }
const kwh = { type: 'number', unit: 'kWh', min: 0, max: 1000000 } as const
const BAT: FieldSpec[] = [
  { name: 'record_date', label: 'Date', type: 'date' },
  { name: 'state_of_charge_pct', label: 'Charge level at end of day', type: 'number', unit: '%', min: 0, max: 100, optional: true },
  { name: 'charge_kwh', label: 'Charged', ...kwh },
  { name: 'discharge_kwh', label: 'Discharged', ...kwh },
]
const GRID: FieldSpec[] = [
  { name: 'record_date', label: 'Date', type: 'date' },
  { name: 'direction', label: 'Direction', type: 'select', options: [['import', 'Imported from grid'], ['export', 'Exported to grid']] },
  { name: 'energy_kwh', label: 'Energy', ...kwh },
  { name: 'rate_per_kwh', label: 'Rate', unit: '₹ a unit', type: 'number', min: 0, max: 100 },
]

function Simulator({ b }: { b: Building }) {
  const [v, set] = useState({ capacity_kw: 5, daily_consumption_kwh: 14, battery_kwh: 5, reserve_pct: 10 })
  const [sky, setSky] = useState<Sky>('clear')
  const slide = (k: keyof typeof v) => ({ value: v[k], onChange: (n: number) => set({ ...v, [k]: n }) })
  const { data, error } = useQuery({
    queryKey: ['flow', b.id, v, sky], placeholderData: (p) => p,
    queryFn: () => api<FlowResult>('/energy/simulate', 'POST', { latitude: b.latitude, longitude: b.longitude, azimuth_deg: b.roof_orientation_deg, tilt_deg: b.roof_type === 'sloped' ? b.roof_tilt_deg : 15, day: today(), sky, ...v }),
  })
  const rows = data?.hours.map((h) => ({ ...h, hour: clock(h.hour), net: h.import - h.export }))
  return (
    <Panel title="Try a battery" action={<Tag tone="apricot">Simulation</Tag>}>
      <div className="grid gap-8 xl:grid-cols-[17rem_1fr]">
        <div className="space-y-5">
          <Slider label="Solar capacity" unit=" kW" min={0} max={30} step={0.5} {...slide('capacity_kw')} />
          <Slider label="Home use" unit=" kWh a day" min={1} max={100} {...slide('daily_consumption_kwh')} />
          <Slider label="Battery size" unit=" kWh" min={0} max={40} {...slide('battery_kwh')} />
          <Slider label="Keep in reserve" unit="%" min={0} max={80} {...slide('reserve_pct')} />
          <Choice label="Sky" value={sky} onChange={setSky} options={[['clear', 'Clear'], ['cloudy', 'Cloudy'], ['rain', 'Rain']]} />
        </div>
        <div className="min-w-0">
          {error && <Problem error={error} />}
          {data && rows && (
            <>
              <div className="mb-6 grid grid-cols-2 gap-5 sm:grid-cols-4">
                <Stat label="Own power" value={data.self_sufficiency_pct} unit="%" note="Share of use met by solar" />
                <Stat label="Generated" value={data.totals.solar} digits={1} unit="kWh" />
                <Stat label="Bought" value={data.totals.import} digits={1} unit="kWh" />
                <Stat label="Exported" value={data.totals.export} digits={1} unit="kWh" />
              </div>
              <Chart title="Through the day" unit="kW" data={rows} x="hour" series={[{ key: 'solar', label: 'Solar', color: SERIES.solar, kind: 'area' }, { key: 'load', label: 'Home use', color: SERIES.home, kind: 'line' }, { key: 'import', label: 'From grid', color: SERIES.grid, kind: 'line' }]} />
              {v.battery_kwh > 0 && <div className="mt-7"><Chart title="Battery charge" unit="%" height={160} data={rows} x="hour" format={(n) => num(n)} series={[{ key: 'soc_pct', label: 'Charge', color: SERIES.home, kind: 'area' }]} /></div>}
              <div className="mt-5"><Assumptions items={data.assumptions} /></div>
            </>
          )}
        </div>
      </div>
    </Panel>
  )
}

export default function Battery() {
  const { building: b } = useBuildings()
  const s = useSettings().data
  return (
    <>
      <PageHead title="Battery and grid">See what a battery would change, and keep a log of the units you store, buy and sell.</PageHead>
      <NeedsBuilding>
        {b && <Simulator key={b.id} b={b} />}
        <div className="mt-5 grid items-start gap-5 2xl:grid-cols-2">
          <Records<Grid> path="/energy/grid-transactions" title="Grid units" noun="grid entry" fields={GRID} empty="Copy the imported and exported units from your net meter or bill."
            initial={{ record_date: today(), direction: 'import', rate_per_kwh: s?.tariff_per_kwh ?? '' }}
            columns={[['Date', (r) => day(r.record_date)], ['Direction', (r) => (r.direction === 'import' ? 'Imported' : 'Exported')], ['Energy', (r) => <span className="figure-num">{num(r.energy_kwh, 1)} kWh</span>], [ 'Value', (r) => <span className="figure-num">{r.direction === 'import' ? 'Paid' : 'Earned'} {rupees(r.energy_kwh * r.rate_per_kwh)}</span>]]} />
          <Records<Bat> path="/energy/battery-records" title="Battery log" noun="battery entry" fields={BAT} initial={{ record_date: today() }} empty="If you have a battery, note its daily charge and discharge."
            columns={[['Date', (r) => day(r.record_date)], ['Charged', (r) => <span className="figure-num">{num(r.charge_kwh, 1)} kWh</span>], ['Discharged', (r) => <span className="figure-num">{num(r.discharge_kwh, 1)} kWh</span>], ['Level', (r) => (r.state_of_charge_pct === null ? 'Not noted' : `${num(r.state_of_charge_pct)}%`)]]} />
        </div>
      </NeedsBuilding>
    </>
  )
}
