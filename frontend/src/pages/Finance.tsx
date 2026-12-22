import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { SchemaForm, type FieldSpec, type Values } from '../components/SchemaForm'
import { Assumptions, Button, ConfirmButton, Empty, inputClass, Loading, Notice, PageHead, Panel, Problem, Stat } from '../components/ui'
import { api } from '../lib/api'
import { dateTime, num, rupees } from '../lib/format'
import { useBuildings, useSettings } from '../lib/session'
import type { FinanceResult } from '../lib/types'

type Saved = { id: number; name: string; inputs: Values; results: FinanceResult; created_at: string }
type Dash = { latest_configuration: { name: string; capacity_kw: number; annual_kwh: number } | null }
const n = (name: string, label: string, unit: string, group: string, min: number, max: number, help?: string): FieldSpec => ({ name, label, unit, group, min, max, help, type: 'number' })
const FIELDS: FieldSpec[] = [
  n('capacity_kw', 'Capacity', 'kW', 'System', 0.1, 1000),
  n('annual_generation_kwh', 'Generation', 'kWh a year', 'System', 1, 5e6),
  n('cost_per_kw', 'Installed cost', '₹ per kW', 'System', 1, 5e5, 'Use the figure from your quote.'),
  n('subsidy', 'Subsidy', '₹', 'System', 0, 1e7, 'Enter only an amount you have confirmed.'),
  n('tariff_per_kwh', 'Tariff you pay', '₹ a unit', 'Rates', 0.1, 100),
  n('export_credit_per_kwh', 'Export credit', '₹ a unit', 'Rates', 0, 100),
  n('self_consumption_pct', 'Solar used at home', '%', 'Rates', 0, 100),
  n('tariff_escalation_pct', 'Tariff rise', '% a year', 'Rates', -10, 20),
  n('maintenance_per_year', 'Maintenance', '₹ a year', 'Long term', 0, 1e7),
  n('degradation_pct', 'Panel ageing', '% a year', 'Long term', 0, 10),
  n('discount_rate_pct', 'Discount rate', '%', 'Long term', 0, 40, 'What your money could earn elsewhere.'),
  { ...n('years', 'Period', 'years', 'Long term', 1, 40), integer: true },
]

export default function Finance() {
  const qc = useQueryClient()
  const { building } = useBuildings()
  const settings = useSettings()
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('/dashboard') })
  const saved = useQuery({ queryKey: ['finance'], queryFn: () => api<Saved[]>('/finance/analyses') })
  const [picked, setPicked] = useState<{ key: number; inputs: Values } | null>(null)
  const [inputs, setInputs] = useState<Values | null>(null)
  const [r, setR] = useState<FinanceResult | null>(null)
  const [name, setName] = useState('')
  const save = useMutation({ mutationFn: () => api('/finance/analyses', 'POST', { name: name.trim() || `${inputs!.capacity_kw} kW analysis`, inputs, building_id: building?.id ?? null }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['finance'] }); setName('') } })
  const remove = useMutation({ mutationFn: (id: number) => api(`/finance/analyses/${id}`, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: ['finance'] }) })
  if (settings.isPending || dash.isPending) return <Loading />
  const c = dash.data?.latest_configuration
  const start = picked?.inputs ?? {
    capacity_kw: c?.capacity_kw ?? 3, annual_generation_kwh: c?.annual_kwh ?? 4200, cost_per_kw: 55000, subsidy: 0, tariff_per_kwh: settings.data?.tariff_per_kwh ?? 7,
    export_credit_per_kwh: settings.data?.export_credit_per_kwh ?? 2.5, self_consumption_pct: 60, tariff_escalation_pct: 3, maintenance_per_year: 1500, degradation_pct: 0.6, discount_rate_pct: 8, years: 25,
  }
  return (
    <>
      <PageHead title="Financial analysis">When the system pays for itself, and what it saves after that.</PageHead>
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.35fr]">
        <Panel title="Your figures">
          {!picked && <Notice className="mb-5">{c ? `Size and generation come from your saved layout, “${c.name}”. ` : ''}The other starting values are placeholders. Replace them with your quote and bill.</Notice>}
          <SchemaForm key={picked?.key ?? 'start'} fields={FIELDS} initial={start} submit="Calculate" onSubmit={async (v) => { setR(await api<FinanceResult>('/finance/analyse', 'POST', v)); setInputs(v); save.reset() }} />
        </Panel>
        <div className="space-y-5">
          <Panel title="Result">
            {!r ? <p className="text-muted">Check the figures and calculate to see the payback.</p> : (
              <div aria-live="polite">
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                  <Stat label="Pays for itself in" value={r.payback_years} digits={1} unit="years" note={r.payback_years === null && 'Not within this period'} />
                  <Stat label="You pay" value={r.net_cost} format={rupees} note={r.net_cost !== r.gross_cost && `${rupees(r.gross_cost)} before subsidy`} />
                  <Stat label="Saved in year one" value={r.first_year_saving} format={rupees} />
                  <Stat label="Saved over the period" value={r.lifetime_saving} format={rupees} />
                  <Stat label="Net present value" value={r.net_present_value} format={rupees} />
                  <Stat label="Yearly return (IRR)" value={r.irr_pct} digits={1} unit="%" />
                </div>
                <div className="mt-7"><Chart title="Running total" unit="₹" note="Crosses zero at payback" zero data={r.cashflow} x="year" format={rupees} series={[{ key: 'cumulative', label: 'Running total', color: SERIES.home, kind: 'area' }]} /></div>
                <div className="mt-5"><Assumptions items={r.assumptions} /></div>
                <div className="mt-6 flex flex-wrap items-end gap-3 border-t border-line pt-5">
                  <label className="text-sm font-medium">Name<input className={`${inputClass} mt-1.5`} maxLength={80} value={name} placeholder={`${inputs?.capacity_kw} kW analysis`} onChange={(e) => setName(e.target.value)} /></label>
                  <Button busy={save.isPending} onClick={() => save.mutate()}>Save analysis</Button>
                  {save.isSuccess && <span role="status" className="pb-3 text-forest">Analysis saved.</span>}
                </div>
                {save.error && <div className="mt-3"><Problem error={save.error} /></div>}
              </div>
            )}
          </Panel>
          <Panel title="Saved analyses">
            {(saved.error ?? remove.error) && <Problem error={(saved.error ?? remove.error)!} />}
            {!saved.data?.length ? <Empty title="No saved analyses">Save one for each quote to compare them.</Empty> : (
              <ul className="divide-y divide-line">
                {saved.data.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="font-semibold">{s.name}</p><p className="text-sm text-muted">{s.results.payback_years ? `Payback in ${num(s.results.payback_years, 1)} years` : 'No payback in the period'}, {rupees(s.results.net_cost)} to pay. {dateTime(s.created_at)}.</p></div>
                    <div className="flex gap-2">
                      <Button small variant="plain" onClick={() => { setPicked({ key: s.id, inputs: s.inputs }); setInputs(s.inputs); setR(s.results); save.reset() }}>Open</Button>
                      <ConfirmButton label="Delete" confirm="Delete analysis" question={`“${s.name}” will be permanently deleted.`} onConfirm={() => remove.mutate(s.id)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
