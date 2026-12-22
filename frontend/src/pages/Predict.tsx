import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { SchemaForm, type FieldSpec, type Values } from '../components/SchemaForm'
import { Button, ConfirmButton, Empty, inputClass, Loading, Notice, PageHead, Panel, Problem } from '../components/ui'
import { api } from '../lib/api'
import { dateTime, num } from '../lib/format'
import { useBuildings } from '../lib/session'
import type { ModelInfo, Prediction } from '../lib/types'

type Result = { predicted_kwh: number; notes: string[]; model: { version: string }; timestamp: string }

/** Invented values that only show what a complete form looks like. */
const EXAMPLE: Values = {
  circle: 'EXAMPLE', division: 'EXAMPLE', sub_division: 'EXAMPLE', section: 'EXAMPLE', mru: 'EXAMPLE', portion: 'EXAMPLE', ucrate_cat: 'EXAMPLE', phase_supply_type: '1',
  volt_lvl: 0.23, new_kva_kw_load_md: 5, bill_load: 5, sanc_load: 5, sol_inst_pack: 3.3, tot_imp_units_kwh: 200, tot_imp_units_kvh: 210, tot_exp_units_kwh: 150, tot_exp_units_kvh: 160,
  posting_year: 2025, posting_month: 5, posting_day: 15, posting_dayofyear: 135, posting_dayofweek: 3, net_meter_age_days: 100, gen_meter_age_days: 100,
  net_meter_date_missing: 0, gen_meter_date_missing: 0, posting_date_missing: 0, import_export_balance: 50, import_export_kvah_balance: 50,
}

function Actual({ p }: { p: Prediction }) {
  const qc = useQueryClient()
  const [v, setV] = useState(p.actual_kwh?.toString() ?? '')
  const save = useMutation({ mutationFn: () => api(`/ml/predictions/${p.id}`, 'PATCH', { actual_kwh: v === '' ? null : Number(v) }), onSuccess: () => qc.invalidateQueries({ queryKey: ['predictions'] }) })
  const changed = v !== (p.actual_kwh?.toString() ?? '')
  return (
    <div className="flex items-center gap-2">
      <input type="number" min={0} step="any" aria-label={`Actual kWh for prediction ${p.id}`} placeholder="Enter reading" className={`${inputClass} min-h-9! w-32!`} value={v} onChange={(e) => setV(e.target.value)} />
      {changed && <Button small busy={save.isPending} onClick={() => save.mutate()}>Save</Button>}
      {save.error && <span role="alert" className="text-sm text-alert">{save.error.message}</span>}
    </div>
  )
}

export default function Predict() {
  const qc = useQueryClient()
  const { building } = useBuildings()
  const [seed, setSeed] = useState<{ n: number; values: Values }>({ n: 0, values: {} })
  const [example, setExample] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const model = useQuery({ queryKey: ['model', 'solar'], queryFn: () => api<ModelInfo>('/ml/models/solar_prediction'), staleTime: Infinity })
  const history = useQuery({ queryKey: ['predictions'], queryFn: () => api<Prediction[]>('/ml/predictions') })
  const remove = useMutation({ mutationFn: (id: number) => api(`/ml/predictions/${id}`, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: ['predictions'] }) })
  const m = model.data
  const fields = useMemo<FieldSpec[]>(() => {
    const order = ['Meter readings', 'Load and system', 'Connection', 'Posting date', 'Meter age']
    return [...(m?.fields ?? [])].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group)).map((f) => {
      const [min, max, integer] = m?.bounds?.[f.name] ?? []
      return { ...f, optional: f.nullable, min: min ?? undefined, max: max ?? undefined, integer, maxLength: 120 }
    })
  }, [m])
  const fillDate = (iso: string) => {
    const d = new Date(`${iso}T00:00Z`)
    if (Number.isNaN(d.getTime())) return
    const y = d.getUTCFullYear()
    const form = Object.fromEntries(new FormData(document.querySelector<HTMLFormElement>('#prediction form')!))
    setSeed((s) => ({ n: s.n + 1, values: { ...form, posting_year: y, posting_month: d.getUTCMonth() + 1, posting_day: d.getUTCDate(), posting_dayofyear: Math.round((d.getTime() - Date.UTC(y, 0, 1)) / 864e5) + 1, posting_dayofweek: (d.getUTCDay() + 6) % 7, posting_date_missing: 0 } }))
  }
  const run = async (features: Values) => {
    setResult(null)
    setResult(await api<Result>('/ml/solar-prediction', 'POST', { features, building_id: building?.id ?? null, label: example ? 'Example values' : null }))
    qc.invalidateQueries({ queryKey: ['predictions'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
  }
  if (model.error) return <Problem error={model.error} retry={model.refetch} />
  if (!m) return <Loading />
  const compared = (history.data ?? []).filter((p) => p.actual_kwh !== null).slice(0, 20).reverse().map((p) => ({ prediction: `#${p.id}`, predicted: p.predicted_kwh, actual: p.actual_kwh }))

  return (
    <>
      <PageHead title="Solar generation prediction">Estimates generation from billing and meter details, using your trained CatBoost model. It does not read the weather, so it is not a forecast.</PageHead>
      {m.status !== 'ready' && <Notice kind="error" className="mb-5">The model is not available. {m.error} No other model is used in its place.</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-[1.7fr_1fr]">
        <Panel title="Model inputs" action={<Button small variant="plain" onClick={() => { setExample(true); setSeed((s) => ({ n: s.n + 1, values: EXAMPLE })) }}>Fill with example values</Button>}>
          {m.preprocessing && <Notice className="mb-5">Enter values prepared the same way as the model’s training data. The step that turns raw bill rows into these values did not come with the model, so raw bills cannot be uploaded here.</Notice>}
          {example && <Notice kind="demo" className="mb-5">These example values are made up. The result shows that the model works, not what your roof will generate.</Notice>}
          <label className="mb-6 block max-w-xs text-sm font-medium">Fill the posting date fields from a date
            <input type="date" className={`${inputClass} mt-1.5`} onChange={(e) => e.target.value && fillDate(e.target.value)} />
          </label>
          <div id="prediction">
            <SchemaForm key={seed.n} columns={3} fields={fields} initial={seed.values} submit="Run prediction" onSubmit={run} />
          </div>
        </Panel>
        <div className="space-y-5 xl:sticky xl:top-20">
          <Panel title="Predicted generation">
            <div aria-live="polite">
              {result ? (
                <>
                  <p className="figure-num text-5xl font-bold text-forest">{num(result.predicted_kwh, 1)} <span className="text-xl font-medium text-muted">kWh</span></p>
                  <p className="mt-2 text-sm text-muted">Model {result.model.version}, {dateTime(result.timestamp)}</p>
                  {result.notes.map((n) => <Notice key={n} kind="warn" className="mt-3">{n}</Notice>)}
                </>
              ) : <p className="text-muted">Complete the form and run the model to see a result.</p>}
            </div>
          </Panel>
          <Panel title="About this model">
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
              <dt className="text-muted">Type</dt><dd>{m.model_type}</dd>
              <dt className="text-muted">Version</dt><dd>{m.version}</dd>
              {Object.entries(m.parameters ?? {}).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k.replaceAll('_', ' ')}</dt><dd>{v}</dd></div>)}
              <dt className="text-muted">Past WAPE</dt><dd>{m.validation_metrics?.wape_pct.toFixed(2)}%</dd>
              <dt className="text-muted">Past MAE</dt><dd>{m.validation_metrics?.mae_kwh.toFixed(2)} kWh</dd>
            </dl>
            <p className="mt-3 text-sm text-muted">{m.validation_metrics?.note}</p>
          </Panel>
        </div>
      </div>
      <Panel title="Your predictions" className="mt-5">
        {remove.error && <Problem error={remove.error} />}
        {history.error ? <Problem error={history.error} /> : !history.data?.length ? <Empty title="No predictions yet">Each one you run is saved here. Add the real reading later to compare.</Empty> : (
          <>
            {compared.length > 0 && <div className="mb-7"><Chart title="Predicted and actual" unit="kWh" data={compared} x="prediction" format={(v) => num(v, 1)} series={[{ key: 'predicted', label: 'Predicted', color: SERIES.home, kind: 'bar' }, { key: 'actual', label: 'Actual', color: SERIES.solar, kind: 'bar' }]} /></div>}
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[42rem] text-left">
                <thead className="text-sm text-muted"><tr>{['Prediction', 'When', 'Predicted', 'Actual reading (kWh)', 'Difference', ''].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h || <span className="sr-only">Delete</span>}</th>)}</tr></thead>
                <tbody>
                  {history.data.map((p) => (
                    <tr key={p.id} className="border-t border-line">
                      <td className="py-2.5 pr-4">#{p.id}{p.label && <span className="ml-2 text-sm text-amber-ink">{p.label}</span>}</td>
                      <td className="py-2.5 pr-4 text-sm">{dateTime(p.created_at)}</td>
                      <td className="figure-num py-2.5 pr-4 font-semibold">{num(p.predicted_kwh, 1)} kWh</td>
                      <td className="py-2.5 pr-4"><Actual key={p.actual_kwh} p={p} /></td>
                      <td className="figure-num py-2.5 pr-4">{p.actual_kwh === null ? <span className="font-sans text-sm text-muted">No reading</span> : `${num(p.predicted_kwh - p.actual_kwh, 1)} kWh`}</td>
                      <td className="py-2.5 text-right"><ConfirmButton label="Delete" confirm="Delete prediction" question={`Prediction #${p.id} and its actual reading will be permanently deleted.`} onConfirm={() => remove.mutate(p.id)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </>
  )
}
