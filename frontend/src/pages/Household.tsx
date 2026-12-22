import { useMemo } from 'react'
import { Chart, SERIES } from '../components/charts'
import { Records, useRecords } from '../components/Records'
import type { FieldSpec } from '../components/SchemaForm'
import { PageHead, Panel, Stat } from '../components/ui'
import { day, num, rupees, today } from '../lib/format'
import { useSettings } from '../lib/session'

type Appliance = { name: string; category: string; watts: number; quantity: number; hours_per_day: number; days_per_month: number; daytime_share_pct: number }
type Reading = { record_date: string; consumption_kwh: number; solar_generation_kwh: number | null; note: string | null }

const CATEGORIES = [['cooling', 'Cooling'], ['kitchen', 'Kitchen'], ['lighting', 'Lighting'], ['water', 'Water pump or heater'], ['laundry', 'Laundry'], ['entertainment', 'Entertainment'], ['vehicle', 'Electric vehicle'], ['other', 'Other']] as const
const APPLIANCE: FieldSpec[] = [
  { name: 'name', label: 'Appliance', maxLength: 80 },
  { name: 'category', label: 'Category', type: 'select', options: CATEGORIES },
  { name: 'watts', label: 'Power', unit: 'W', type: 'number', min: 1, max: 100000, help: 'Printed on the rating label.' },
  { name: 'quantity', label: 'How many', type: 'number', integer: true, min: 1, max: 500 },
  { name: 'hours_per_day', label: 'Hours a day', type: 'number', min: 0, max: 24 },
  { name: 'days_per_month', label: 'Days a month', type: 'number', integer: true, min: 1, max: 31 },
  { name: 'daytime_share_pct', label: 'Share used in daylight', unit: '%', type: 'number', min: 0, max: 100 },
]
const READING: FieldSpec[] = [
  { name: 'record_date', label: 'Date', type: 'date', wide: true },
  { name: 'consumption_kwh', label: 'Used at home', unit: 'kWh', type: 'number', min: 0, max: 1000000 },
  { name: 'solar_generation_kwh', label: 'Solar generated', unit: 'kWh', type: 'number', min: 0, max: 1000000, optional: true, help: 'From your inverter or generation meter.' },
  { name: 'note', label: 'Note', optional: true, maxLength: 255, wide: true },
]
const monthly = (a: Appliance) => (a.watts * a.quantity * a.hours_per_day * a.days_per_month) / 1000

export default function Household() {
  const apps = useRecords<Appliance>('/energy/appliances').data
  const readings = useRecords<Reading>('/energy/records').data
  const tariff = useSettings().data?.tariff_per_kwh
  const total = apps?.reduce((s, a) => s + monthly(a), 0) ?? 0
  const daytime = apps?.reduce((s, a) => s + (monthly(a) * a.daytime_share_pct) / 100, 0) ?? 0
  const top = useMemo(() => [...(apps ?? [])].sort((a, b) => monthly(b) - monthly(a)).slice(0, 8).map((a) => ({ appliance: a.name, kwh: Math.round(monthly(a) * 10) / 10 })), [apps])
  const chart = useMemo(() => [...(readings ?? [])].slice(0, 60).reverse().map((r) => ({ date: day(r.record_date), use: r.consumption_kwh, solar: r.solar_generation_kwh })), [readings])
  return (
    <>
      <PageHead title="Household energy">What uses power at home, and how much you use each day.</PageHead>
      {!!apps?.length && (
        <Panel className="mb-5">
          <div className="grid items-center gap-8 lg:grid-cols-[1fr_1.6fr]">
            <div className="grid grid-cols-2 gap-6">
              <Stat label="Estimated each month" value={total} unit="kWh" note="From your appliance list" />
              <Stat label="Used in daylight" value={total ? (100 * daytime) / total : null} unit="%" />
              <Stat label="Estimated cost" value={tariff ? total * tariff : null} format={rupees} note={tariff ? `At ₹${tariff} a unit, before solar` : 'Set your tariff in settings'} />
            </div>
            <Chart title="Biggest loads" unit="kWh a month" note="Estimated" height={210} data={top} x="appliance" format={(v) => num(v, 1)} series={[{ key: 'kwh', label: 'Home use', color: SERIES.home, kind: 'bar' }]} />
          </div>
        </Panel>
      )}
      <div className="grid items-start gap-5 2xl:grid-cols-2">
        <Records<Appliance> path="/energy/appliances" title="Appliances" noun="appliance" fields={APPLIANCE} empty="Start with the big ones: air conditioner, geyser, fridge and pump."
          initial={{ category: 'cooling', quantity: 1, days_per_month: 30, daytime_share_pct: 50 }}
          columns={[['Appliance', (a) => <>{a.name}{a.quantity > 1 && ` × ${a.quantity}`}</>], ['Power', (a) => `${num(a.watts)} W`], ['Hours a day', (a) => num(a.hours_per_day, 1)], ['Each month', (a) => <strong className="figure-num">{num(monthly(a), 1)} kWh</strong>]]} />
        <Records<Reading> path="/energy/records" title="Daily readings" noun="reading" fields={READING} initial={{ record_date: today() }} empty="Enter what your meter and inverter show for a day."
          columns={[['Date', (r) => day(r.record_date)], ['Used', (r) => <span className="figure-num">{num(r.consumption_kwh, 1)} kWh</span>], ['Solar', (r) => (r.solar_generation_kwh === null ? <span className="text-muted">No reading</span> : <span className="figure-num">{num(r.solar_generation_kwh, 1)} kWh</span>)], ['Note', (r) => r.note]]}>
          <div className="mb-6"><Chart title="Daily use and generation" unit="kWh" height={230} data={chart} x="date" series={[{ key: 'solar', label: 'Solar', color: SERIES.solar, kind: 'bar' }, { key: 'use', label: 'Home use', color: SERIES.home, kind: 'bar' }]} /></div>
        </Records>
      </div>
    </>
  )
}
