import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { SchemaForm, type FieldSpec } from '../components/SchemaForm'
import { ConfirmButton, cx, Empty, Loading, Notice, PageHead, Panel, Problem, Stat } from '../components/ui'
import { api } from '../lib/api'
import { dateTime, day, rupees, today } from '../lib/format'
import { useBuildings } from '../lib/session'
import type { Summary } from '../lib/types'

type Report = { id: number; title: string; period_start: string; period_end: string; data: Summary; created_at: string }
const FIELDS: FieldSpec[] = [
  { name: 'title', label: 'Title', maxLength: 120, wide: true },
  { name: 'period_start', label: 'From', type: 'date' },
  { name: 'period_end', label: 'To', type: 'date' },
  { name: 'only', label: 'Only the selected building', type: 'checkbox' },
]

export default function Reports() {
  const qc = useQueryClient()
  const { building } = useBuildings()
  const [open, setOpen] = useState<number | null>(null)
  const { data, error } = useQuery({ queryKey: ['reports'], queryFn: () => api<Report[]>('/reports') })
  const remove = useMutation({ mutationFn: (id: number) => api(`/reports/${id}`, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: ['reports'] }) })
  const r = data?.find((x) => x.id === open) ?? data?.[0]
  const t = r?.data.totals
  return (
    <>
      <PageHead title="Reports and analytics">A summary of your own records for any period. Days without a reading stay blank.</PageHead>
      <div className="grid items-start gap-5 xl:grid-cols-[22rem_1fr]">
        <div className="space-y-5">
          <Panel title="New report">
            <SchemaForm fields={FIELDS} submit="Create report" initial={{ title: 'Last 30 days', period_start: today(-29), period_end: today() }}
              onSubmit={async ({ only, ...v }) => { const made = await api<Report>('/reports', 'POST', { ...v, building_id: only ? (building?.id ?? null) : null }); await qc.invalidateQueries({ queryKey: ['reports'] }); setOpen(made.id) }} />
          </Panel>
          {!!data?.length && (
            <Panel title="Saved reports">
              <ul className="space-y-1">
                {data.map((x) => (
                  <li key={x.id}><button type="button" aria-current={x.id === r?.id} onClick={() => setOpen(x.id)} className={cx('w-full rounded-lg px-3 py-2 text-left', x.id === r?.id ? 'bg-mint' : 'hover:bg-paper')}><span className="block font-semibold">{x.title}</span><span className="text-sm text-muted">{day(x.period_start)} to {day(x.period_end)}</span></button></li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
        <div>
          {(error ?? remove.error) && <Problem error={(error ?? remove.error)!} />}
          {!data ? !error && <Loading /> : !r || !t ? <Empty title="No reports yet">Create one to see totals and a daily chart, and to download the data.</Empty> : (
            <Panel title={r.title} action={
              <div className="flex gap-2">
                <a href={`/api/reports/${r.id}/csv`} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold hover:border-leaf"><Download size={16} aria-hidden /> Download CSV</a>
                <ConfirmButton label="Delete" confirm="Delete report" question={`“${r.title}” will be permanently deleted. Your readings are kept.`} onConfirm={() => remove.mutate(r.id)} />
              </div>}>
              <p className="-mt-2 mb-6 text-sm text-muted">{day(r.period_start)} to {day(r.period_end)}. {r.data.days_with_records} {r.data.days_with_records === 1 ? 'day' : 'days'} with records. Created {dateTime(r.created_at)}.</p>
              <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
                <Stat label="Solar generated" value={t.solar_generation_kwh} digits={1} unit="kWh" />
                <Stat label="Used at home" value={t.consumption_kwh} digits={1} unit="kWh" />
                <Stat label="Imported" value={t.import_kwh} digits={1} unit="kWh" />
                <Stat label="Exported" value={t.export_kwh} digits={1} unit="kWh" />
                <Stat label="Paid for imports" value={t.import_cost} format={rupees} />
                <Stat label="Export credit" value={t.export_credit} format={rupees} />
                <Stat label="Estimated saving" value={t.estimated_saving} format={rupees} note="Solar used at home at your tariff, plus export credit" />
                <Stat label="Estimated CO₂ avoided" value={t.estimated_co2_avoided_kg} unit="kg" />
              </div>
              {r.data.daily.length ? (
                <div className="mt-8 space-y-9">
                  <Chart title="Generation and use" unit="kWh a day" data={r.data.daily.map((d) => ({ ...d, date: day(d.date) }))} x="date" series={[{ key: 'solar_generation_kwh', label: 'Solar', color: SERIES.solar, kind: 'bar' }, { key: 'consumption_kwh', label: 'Home use', color: SERIES.home, kind: 'bar' }]} />
                  <Chart title="Grid units" unit="kWh a day" data={r.data.daily.map((d) => ({ ...d, date: day(d.date) }))} x="date" series={[{ key: 'import_kwh', label: 'Imported', color: SERIES.grid, kind: 'bar' }, { key: 'export_kwh', label: 'Exported', color: SERIES.solar, kind: 'bar' }]} />
                </div>
              ) : <Notice className="mt-7">There are no records in this period.</Notice>}
            </Panel>
          )}
        </div>
      </div>
    </>
  )
}
