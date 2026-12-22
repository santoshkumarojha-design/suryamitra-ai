import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Chart, SERIES } from '../components/charts'
import { SchemaForm, type FieldSpec, type Values } from '../components/SchemaForm'
import { Assumptions, Button, ConfirmButton, Empty, NeedsBuilding, Notice, PageHead, Panel, Problem, Stat, Tag } from '../components/ui'
import { api } from '../lib/api'
import { compass, dateTime, MONTHS, num } from '../lib/format'
import { useBuildings } from '../lib/session'
import type { Building, LayoutInput, LayoutResult } from '../lib/types'
import { stairRoom } from '../lib/roof'
import { layoutFor } from './Studio'

const FIELDS: FieldSpec[] = [
  { name: 'roof_length_m', label: 'Roof length', unit: 'm', type: 'number', min: 1, max: 200, group: 'Roof' },
  { name: 'roof_width_m', label: 'Roof width', unit: 'm', type: 'number', min: 1, max: 200, group: 'Roof' },
  { name: 'roof_area_m2', label: 'Roof area', unit: 'm²', type: 'number', min: 1, max: 40000, optional: true, group: 'Roof' },
  { name: 'roof_type', label: 'Roof type', type: 'select', options: [['flat', 'Flat'], ['sloped', 'Sloped']], group: 'Roof' },
  { name: 'roof_orientation_deg', label: 'Direction it faces', unit: '°', type: 'number', min: 0, max: 359.9, help: '180 is south.', group: 'Roof' },
  { name: 'roof_tilt_deg', label: 'Roof tilt', unit: '°', type: 'number', min: 0, max: 60, help: 'Used for sloped roofs.', group: 'Roof' },
  { name: 'panel_length_m', label: 'Panel length', unit: 'm', type: 'number', min: 0.31, max: 3, group: 'Panels' },
  { name: 'panel_width_m', label: 'Panel width', unit: 'm', type: 'number', min: 0.31, max: 2, group: 'Panels' },
  { name: 'panel_watts', label: 'Panel power', unit: 'W', type: 'number', min: 50, max: 1000, group: 'Panels' },
  { name: 'panel_tilt_deg', label: 'Panel tilt', unit: '°', type: 'number', min: 0, max: 60, help: 'Used for flat roofs.', group: 'Panels' },
  { name: 'panel_spacing_m', label: 'Gap between panels', unit: 'm', type: 'number', min: 0, max: 5, group: 'Panels' },
  { name: 'edge_setback_m', label: 'Clear edge', unit: 'm', type: 'number', min: 0, max: 5, group: 'Panels' },
  { name: 'shading_loss_pct', label: 'Shading loss', unit: '%', type: 'number', min: 0, max: 90, group: 'Losses' },
  { name: 'system_loss_pct', label: 'System loss', unit: '%', type: 'number', min: 0, max: 60, help: 'Wiring, inverter and dust.', group: 'Losses' },
  { name: 'stairs', label: 'Keep clear of a stair room in the back corner', type: 'checkbox', group: 'Losses' },
]
const PANEL = { panel_length_m: 2.28, panel_width_m: 1.13, panel_watts: 550, panel_tilt_deg: 15, panel_spacing_m: 0.05, edge_setback_m: 0.5, shading_loss_pct: 5, system_loss_pct: 14 }

type Config = { id: number; name: string; panel_count: number; capacity_kw: number; results: LayoutResult; created_at: string }

function Usable({ b }: { b: Building }) {
  const [sim, setSim] = useState(false)
  const [res, setRes] = useState<{ usable_area_m2: number; assumptions: string[]; demo: boolean } | null>(null)
  return (
    <Panel title="Usable roof area" action={<Tag tone="apricot">Demo model</Tag>}>
      <Notice kind="demo" className="mb-5">This demo multiplies two numbers you type. It does not look at your photos or find obstacles.</Notice>
      <label className="mb-5 flex items-center gap-3"><input type="checkbox" className="size-5 accent-leaf" checked={sim} onChange={(e) => setSim(e.target.checked)} /> Turn on simulation mode</label>
      <SchemaForm submit="Estimate usable area" initial={{ roof_area_m2: b.roof_area_m2, obstruction: 20 }}
        fields={[{ name: 'roof_area_m2', label: 'Roof area', unit: 'm²', type: 'number', min: 1, max: 40000 }, { name: 'obstruction', label: 'Taken up by obstacles', unit: '%', type: 'number', min: 0, max: 99 }]}
        onSubmit={async (v) => setRes(await api('/ml/roof-detection', 'POST', { roof_area_m2: v.roof_area_m2, obstruction_fraction: v.obstruction / 100, simulation: sim, building_id: b.id }))} />
      {res && <div className="mt-6 space-y-3" aria-live="polite"><Stat label="Usable area, demo estimate" value={res.usable_area_m2} digits={1} unit="m²" /><Assumptions items={res.assumptions} /></div>}
    </Panel>
  )
}

function OptimiseFor({ b }: { b: Building }) {
  const qc = useQueryClient()
  const start = { ...layoutFor(b), ...PANEL, stairs: b.roof_type === 'flat' }
  const toInput = ({ stairs, ...v }: Values): LayoutInput => {
    const room = stairs ? stairRoom(v.roof_length_m, v.roof_width_m) : null
    return { latitude: b.latitude, longitude: b.longitude, ...v, obstructions: room ? [room] : [] } as LayoutInput
  }
  const [input, setInput] = useState(() => toInput(start))
  const { data: r, error } = useQuery({ queryKey: ['layout', JSON.stringify(input)], queryFn: () => api<LayoutResult>('/solar/optimise', 'POST', input), placeholderData: (p) => p })
  const saved = useQuery({ queryKey: ['configs', b.id], queryFn: () => api<Config[]>(`/buildings/${b.id}/panel-configurations`) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['configs'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) }
  const save = useMutation({ mutationFn: () => api(`/buildings/${b.id}/panel-configurations`, 'POST', { name: `${num(r!.capacity_kw, 1)} kW at ${r!.tilt_deg}°`, inputs: input }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: number) => api(`/panel-configurations/${id}`, 'DELETE'), onSuccess: refresh })
  return (
    <>
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.35fr]">
        <Panel title="Inputs"><SchemaForm fields={FIELDS} initial={start} submit="Update layout" onSubmit={async (v) => setInput(toInput(v))} /></Panel>
        <div className="space-y-5">
          {error && <Problem error={error} />}
          {r && (
            <Panel title="Result" action={<><Tag tone="apricot">Simulated</Tag><Button small busy={save.isPending} disabled={!r.panel_count} onClick={() => save.mutate()}>Save layout</Button></>}>
              {save.error && <Problem error={save.error} />}
              {!r.panel_count && <Notice kind="warn" className="mb-4">No panels fit. Try a smaller clear edge or a smaller panel.</Notice>}
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                <Stat label="Panels" value={r.panel_count} note={r.layout.portrait ? 'Portrait' : 'Landscape'} />
                <Stat label="Capacity" value={r.capacity_kw} digits={2} unit="kW" />
                <Stat label="Roof covered" value={r.roof_utilisation_pct} digits={1} unit="%" />
                <Stat label="Each year" value={r.annual_kwh} unit="kWh" />
                <Stat label="Each year per kW" value={r.specific_yield_kwh_per_kw} unit="kWh" />
                <Stat label="Space between rows" value={r.layout.row_gap_m} digits={2} unit="m" />
              </div>
              {input.roof_type === 'flat' && <p className="mt-5">For a roof facing {compass(r.azimuth_deg)}, a tilt of <strong>{r.best_tilt_deg}°</strong> gives the most energy per panel. A lower tilt can still win overall, because rows fit closer together.</p>}
              <div className="mt-6"><Chart title="Month by month" unit="kWh" height={220} data={r.monthly_kwh.map((v, i) => ({ month: MONTHS[i], kwh: v }))} x="month" format={(v) => num(v)} series={[{ key: 'kwh', label: 'Generation', color: SERIES.solar, kind: 'bar' }]} /></div>
            </Panel>
          )}
          {r && (
            <Panel title="What if it were turned or tilted?">
              <div className="grid gap-8 lg:grid-cols-2">
                <Chart title="By direction" unit="kWh a year per kW" height={200} data={r.direction_comparison} x="direction" format={(v) => num(v)} series={[{ key: 'kwh_per_kw', label: 'Generation', color: SERIES.solar, kind: 'bar' }]} />
                <Chart title="By tilt" unit="kWh a year per kW" height={200} data={r.tilt_comparison.map((t) => ({ tilt: `${t.tilt}°`, v: t.kwh_per_kw }))} x="tilt" format={(v) => num(v)} series={[{ key: 'v', label: 'Generation', color: SERIES.solar, kind: 'bar' }]} />
              </div>
              <div className="mt-6"><Assumptions items={r.assumptions} /></div>
            </Panel>
          )}
        </div>
      </div>
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[1fr_1.35fr]">
        <Usable b={b} />
        <Panel title="Saved layouts">
          {(saved.error ?? remove.error) && <Problem error={(saved.error ?? remove.error)!} />}
          {!saved.data?.length ? <Empty title="No saved layouts">Save a layout here or in the 3D studio to compare it later.</Empty> : (
            <ul className="divide-y divide-line">
              {saved.data.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div><p className="font-semibold">{c.name}</p><p className="text-sm text-muted">{c.panel_count} panels, {num(c.capacity_kw, 2)} kW, {num(c.results.annual_kwh)} kWh a year. Saved {dateTime(c.created_at)}.</p></div>
                  <ConfirmButton label="Delete" confirm="Delete layout" question={`The layout “${c.name}” will be permanently deleted.`} onConfirm={() => remove.mutate(c.id)} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}

export default function Optimise() {
  const { building: b } = useBuildings()
  return (
    <>
      <PageHead title="Panel optimisation">Find out how many panels fit and which angle works best.</PageHead>
      <NeedsBuilding>{b && <OptimiseFor key={b.id} b={b} />}</NeedsBuilding>
    </>
  )
}
