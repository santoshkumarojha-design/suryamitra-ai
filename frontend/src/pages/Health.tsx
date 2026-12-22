import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import { useState } from 'react'
import { SchemaForm, type FieldSpec } from '../components/SchemaForm'
import { Assumptions, ConfirmButton, Empty, Notice, PageHead, Panel, Problem, Tag } from '../components/ui'
import { api } from '../lib/api'
import { dateTime, num } from '../lib/format'
import { useBuildings } from '../lib/session'
import { HEALTH } from './Dashboard'

type Result = { deviation_pct: number; anomaly_score: number; status: string; thresholds: { attention_pct: number; significant_pct: number }; possible_causes: string[]; assumptions: string[] }
type Row = { id: number; expected_kwh: number; actual_kwh: number; deviation_pct: number; status: string; is_demo: boolean; created_at: string }
const FIELDS: FieldSpec[] = [
  { name: 'expected_kwh', label: 'Expected generation', unit: 'kWh', type: 'number', min: 0.01, max: 1e7, help: 'From a prediction, a simulation or the same month last year.' },
  { name: 'actual_kwh', label: 'Actual generation', unit: 'kWh', type: 'number', min: 0, max: 1e7, help: 'From your generation meter, for the same period.' },
]
const ICON = { mint: CheckCircle2, apricot: AlertTriangle, alert: XCircle }
const FILL = { mint: 'bg-mint text-forest', apricot: 'bg-apricot text-amber-ink', alert: 'bg-[#fdeceA] text-alert' }
const gap = (d: number) => (d < 0 ? `${num(-d, 1)}% below expected` : d > 0 ? `${num(d, 1)}% above expected` : 'As expected')

export default function Health() {
  const qc = useQueryClient()
  const { building } = useBuildings()
  const [sim, setSim] = useState(false)
  const [r, setR] = useState<Result | null>(null)
  const history = useQuery({ queryKey: ['health'], queryFn: () => api<Row[]>('/ml/solar-health-results') })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['health'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) }
  const remove = useMutation({ mutationFn: (id: number) => api(`/ml/solar-health-results/${id}`, 'DELETE'), onSuccess: refresh })
  const tone = r ? HEALTH[r.status][1] : 'mint'
  const Icon = ICON[tone]
  return (
    <>
      <PageHead title="Solar health">Compare expected and actual generation to spot a problem early.</PageHead>
      <Notice kind="demo" className="mb-5">This check is a demo. It works out the gap between two numbers and applies rule-of-thumb limits. No model has been trained for it yet.</Notice>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel title="Check a period">
          <label className="mb-5 flex items-center gap-3"><input type="checkbox" className="size-5 accent-leaf" checked={sim} onChange={(e) => setSim(e.target.checked)} /> Turn on simulation mode</label>
          <SchemaForm fields={FIELDS} submit="Check generation" onSubmit={async (v) => { setR(null); setR(await api<Result>('/ml/solar-health', 'POST', { ...v, simulation: sim, building_id: building?.id ?? null })); refresh() }} />
        </Panel>
        <Panel title="Result" action={<Tag tone="apricot">Demo model</Tag>}>
          <div aria-live="polite">
            {!r ? <p className="text-muted">Enter two readings to see the comparison.</p> : (
              <>
                <div className={`flex items-center gap-4 rounded-2xl p-5 ${FILL[tone]}`}><Icon size={34} aria-hidden /><div><p className="font-display text-xl font-bold">{HEALTH[r.status][0]}</p><p>{gap(r.deviation_pct)}</p></div></div>
                <p className="mt-5">Demo anomaly score: <strong className="figure-num">{r.anomaly_score}</strong> on a scale from 0 to 1.</p>
                <p className="mt-1 text-sm text-muted">Attention from {r.thresholds.attention_pct}% below expected, significant from {r.thresholds.significant_pct}%. Both are rules of thumb.</p>
                {r.possible_causes.length > 0 && <><h3 className="mt-5 text-base">Possible causes to check</h3><ul className="mt-2 list-disc pl-5">{r.possible_causes.map((c) => <li key={c}>{c}</li>)}</ul></>}
                <div className="mt-5"><Assumptions items={r.assumptions} /></div>
              </>
            )}
          </div>
        </Panel>
      </div>
      <Panel title="Past checks" className="mt-5">
        {(history.error ?? remove.error) && <Problem error={(history.error ?? remove.error)!} />}
        {!history.data?.length ? <Empty title="No checks yet">Results are saved here so you can see a trend.</Empty> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[38rem] text-left">
              <thead className="text-sm text-muted"><tr>{['When', 'Expected', 'Actual', 'Gap', 'Status'].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}<th><span className="sr-only">Delete</span></th></tr></thead>
              <tbody>
                {history.data.map((h) => (
                  <tr key={h.id} className="border-t border-line">
                    <td className="py-2.5 pr-4 text-sm">{dateTime(h.created_at)}</td><td className="figure-num py-2.5 pr-4">{num(h.expected_kwh, 1)} kWh</td><td className="figure-num py-2.5 pr-4">{num(h.actual_kwh, 1)} kWh</td>
                    <td className="py-2.5 pr-4">{gap(h.deviation_pct)}</td><td className="py-2.5 pr-4"><Tag tone={HEALTH[h.status][1]}>{HEALTH[h.status][0]}</Tag>{h.is_demo && <span className="ml-2 text-sm text-muted">Demo</span>}</td>
                    <td className="py-2 text-right"><ConfirmButton label="Delete" confirm="Delete check" question="This saved check will be permanently deleted." onConfirm={() => remove.mutate(h.id)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  )
}
