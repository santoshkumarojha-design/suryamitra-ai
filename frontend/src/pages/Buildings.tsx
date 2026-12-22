import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SchemaForm, type FieldSpec, type Values } from '../components/SchemaForm'
import { Button, ConfirmButton, Dialog, Empty, Loading, PageHead, Panel, Problem } from '../components/ui'
import { api } from '../lib/api'
import { compass, num } from '../lib/format'
import { useBuildings } from '../lib/session'
import type { Building } from '../lib/types'

export const TYPES = [['rcc_flat', 'RCC flat rooftop'], ['sloped', 'Sloped rooftop'], ['independent', 'Independent house'], ['duplex', 'Duplex house'], ['multi_storey', 'Multi-storey house'], ['apartment', 'Apartment rooftop']] as const
const CITIES: Record<string, [number, number]> = {
  Ahmedabad: [23.02, 72.57], Bengaluru: [12.97, 77.59], Bhopal: [23.26, 77.41], Chennai: [13.08, 80.27], Delhi: [28.61, 77.21], Hyderabad: [17.39, 78.49],
  Jaipur: [26.91, 75.79], Kochi: [9.93, 76.27], Kolkata: [22.57, 88.36], Lucknow: [26.85, 80.95], Mumbai: [19.08, 72.88], Nagpur: [21.15, 79.09], Pune: [18.52, 73.86], Surat: [21.17, 72.83],
}
const FIELDS: FieldSpec[] = [
  { name: 'name', label: 'Building name', maxLength: 120, group: 'Building' },
  { name: 'building_type', label: 'Type', type: 'select', options: TYPES, group: 'Building' },
  { name: 'floors', label: 'Floors', type: 'number', integer: true, min: 1, max: 80, group: 'Building' },
  { name: 'height_m', label: 'Height', unit: 'm', type: 'number', min: 1, max: 300, group: 'Building' },
  { name: 'address', label: 'Address', optional: true, maxLength: 255, wide: true, group: 'Location' },
  { name: 'city', label: 'City', maxLength: 80, group: 'Location' },
  { name: 'latitude', label: 'Latitude', type: 'number', min: 6, max: 38, help: 'Between 6 and 38 in India.', group: 'Location' },
  { name: 'longitude', label: 'Longitude', type: 'number', min: 68, max: 98, help: 'Between 68 and 98 in India.', group: 'Location' },
  { name: 'roof_type', label: 'Roof type', type: 'select', options: [['flat', 'Flat'], ['sloped', 'Sloped']], group: 'Roof' },
  { name: 'roof_length_m', label: 'Length', unit: 'm', type: 'number', min: 1, max: 200, help: 'The edge the panel rows run along.', group: 'Roof' },
  { name: 'roof_width_m', label: 'Width', unit: 'm', type: 'number', min: 1, max: 200, help: 'On a sloped roof, measure along the slope.', group: 'Roof' },
  { name: 'roof_area_m2', label: 'Area', unit: 'm²', type: 'number', min: 1, max: 40000, optional: true, help: 'Leave blank to use length × width.', group: 'Roof' },
  { name: 'roof_orientation_deg', label: 'Direction it faces', unit: '°', type: 'number', min: 0, max: 359.9, help: '0 is north, 90 east, 180 south, 270 west.', group: 'Roof' },
  { name: 'roof_tilt_deg', label: 'Roof tilt', unit: '°', type: 'number', min: 0, max: 60, help: '0 for a flat terrace.', group: 'Roof' },
]
const START: Values = { building_type: 'rcc_flat', floors: 2, height_m: 6.6, roof_type: 'flat', roof_orientation_deg: 180, roof_tilt_deg: 0 }

export default function Buildings() {
  const { buildings, loading, error, select } = useBuildings()
  const [params, setParams] = useSearchParams()
  const [edit, setEdit] = useState<Building | 'new' | null>(params.has('new') ? 'new' : null)
  const [city, setCity] = useState('')
  const qc = useQueryClient()
  const go = useNavigate()
  const remove = useMutation({ mutationFn: (id: number) => api(`/buildings/${id}`, 'DELETE'), onSuccess: () => qc.invalidateQueries() })
  const close = () => {
    setEdit(null)
    setCity('')
    if (params.has('new')) setParams({}, { replace: true })
  }
  const save = async (v: Values) => {
    const body = { ...v, roof_area_m2: v.roof_area_m2 ?? v.roof_length_m * v.roof_width_m }
    const b = edit === 'new' ? await api<Building>('/buildings', 'POST', body) : await api<Building>(`/buildings/${(edit as Building).id}`, 'PUT', body)
    await qc.invalidateQueries({ queryKey: ['buildings'] })
    select(b.id)
    close()
  }
  const place = CITIES[city]
  const initial = edit === 'new' ? { ...START, ...(place && { city, latitude: place[0], longitude: place[1] }) } : (edit ?? undefined)
  const add = <Button onClick={() => setEdit('new')}><Plus size={18} aria-hidden /> Add building</Button>

  return (
    <>
      <PageHead title="My buildings" action={buildings.length > 0 && add}>Each building keeps its own roof, photos, layouts and records.</PageHead>
      {error && <Problem error={error} />}
      {remove.error && <Problem error={remove.error} />}
      {loading ? <Loading /> : !buildings.length ? (
        <Empty title="No buildings yet" action={add}>You need the roof’s length, width and the direction it faces.</Empty>
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {buildings.map((b) => (
            <li key={b.id}>
              <Panel className="h-full">
                <div className="flex gap-5">
                  <svg viewBox="-50 -50 100 100" className="size-24 shrink-0" role="img" aria-label={`Faces ${compass(b.roof_orientation_deg)}`}>
                    <circle r="48" fill="#e8f5ec" />
                    <text y="-36" textAnchor="middle" fontSize="11" fill="#5a625c">N</text>
                    <g transform={`rotate(${b.roof_orientation_deg - 180}) scale(${44 / Math.max(b.roof_length_m, b.roof_width_m)})`}>
                      <rect x={-b.roof_length_m / 2} y={-b.roof_width_m / 2} width={b.roof_length_m} height={b.roof_width_m} fill="#145a42" />
                    </g>
                    <path transform={`rotate(${b.roof_orientation_deg - 180})`} d="M-5 32h10L0 41z" fill="#f59e0b" />
                  </svg>
                  <div className="min-w-0">
                    <h2 className="truncate text-xl">{b.name}</h2>
                    <p className="text-muted">{TYPES.find(([k]) => k === b.building_type)?.[1]} in {b.city}</p>
                    <p className="mt-2 text-sm">{num(b.roof_length_m, 1)} × {num(b.roof_width_m, 1)} m {b.roof_type} roof, {num(b.roof_area_m2, 1)} m², facing {compass(b.roof_orientation_deg)}. {b.floors} {b.floors === 1 ? 'floor' : 'floors'}. {b.image_count} {b.image_count === 1 ? 'photo' : 'photos'}.</p>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button small onClick={() => { select(b.id); go('/app/studio') }}>Open in studio</Button>
                  <Button small variant="plain" onClick={() => { select(b.id); go('/app/upload') }}>Photos</Button>
                  <Button small variant="plain" onClick={() => setEdit(b)}>Edit</Button>
                  <ConfirmButton label="Delete" confirm="Delete building" busy={remove.isPending && remove.variables === b.id} onConfirm={() => remove.mutate(b.id)}
                    question={`This permanently deletes ${b.name} with its photos, 3D model and saved layouts. Energy records stay in your account.`} />
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      <Dialog title={edit === 'new' ? 'Add building' : 'Edit building'} open={!!edit} onClose={close}>
        {edit === 'new' && (
          <label className="mb-6 block text-sm font-medium">
            Start from a city
            <select className="mt-1.5 min-h-11 w-full rounded-lg border border-stone/60 bg-white px-3" value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Choose to fill in the location</option>
              {Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        )}
        <SchemaForm key={`${city}${edit === 'new'}`} fields={FIELDS} initial={initial} submit={edit === 'new' ? 'Add building' : 'Save changes'} onSubmit={save} />
      </Dialog>
    </>
  )
}
