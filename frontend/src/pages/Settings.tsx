import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { SchemaForm, type FieldSpec } from '../components/SchemaForm'
import { Button, inputClass, Loading, PageHead, Panel, Problem, Tag } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useBuildings, useSettings, useUser } from '../lib/session'
import type { ModelInfo, User } from '../lib/types'

const PROFILE: FieldSpec[] = [
  { name: 'full_name', label: 'Full name', maxLength: 120, autoComplete: 'name' },
  { name: 'phone', label: 'Phone', optional: true, maxLength: 20, autoComplete: 'tel' },
  { name: 'city', label: 'City', optional: true, maxLength: 80 },
  { name: 'state', label: 'State', optional: true, maxLength: 80 },
]
const PASSWORD: FieldSpec[] = [
  { name: 'current_password', label: 'Current password', type: 'password', autoComplete: 'current-password' },
  { name: 'new_password', label: 'New password', type: 'password', minLength: 10, maxLength: 128, autoComplete: 'new-password' },
  { name: 'repeat', label: 'New password again', type: 'password', autoComplete: 'new-password' },
]

function Admin() {
  const qc = useQueryClient()
  const { data: me } = useUser()
  const { data, error } = useQuery({ queryKey: ['admin-users'], queryFn: () => api<{ items: (User & { is_active: boolean })[] }>('/admin/users') })
  const patch = useMutation({ mutationFn: ({ id, ...body }: { id: number; role?: string; is_active?: boolean }) => api(`/admin/users/${id}`, 'PATCH', body), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-users'] }) })
  return (
    <Panel title="Accounts">
      {(error ?? patch.error) && <Problem error={(error ?? patch.error)!} />}
      <ul className="divide-y divide-line">
        {data?.items.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="font-semibold">{u.full_name}</p><p className="text-sm text-muted">{u.email}{!u.is_active && ', access off'}</p></div>
            {u.id === me?.id ? <Tag>You</Tag> : (
              <div className="flex gap-2">
                <select aria-label={`Role for ${u.full_name}`} className={`${inputClass} min-h-9! w-auto!`} value={u.role} onChange={(e) => patch.mutate({ id: u.id, role: e.target.value })}><option value="user">User</option><option value="admin">Administrator</option></select>
                <Button small variant="plain" onClick={() => patch.mutate({ id: u.id, is_active: !u.is_active })}>{u.is_active ? 'Turn off access' : 'Turn on access'}</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export default function SettingsPage() {
  const qc = useQueryClient()
  const { data: user } = useUser()
  const { buildings } = useBuildings()
  const settings = useSettings()
  const models = useQuery({ queryKey: ['models'], queryFn: () => api<ModelInfo[]>('/ml/models') })
  const energy = useMemo<FieldSpec[]>(() => [
    { name: 'tariff_per_kwh', label: 'Tariff you pay', unit: '₹ a unit', type: 'number', min: 0.01, max: 100, optional: true, help: 'From your electricity bill.' },
    { name: 'export_credit_per_kwh', label: 'Export credit', unit: '₹ a unit', type: 'number', min: 0, max: 100, optional: true },
    { name: 'grid_emission_kg_per_kwh', label: 'Grid emissions', unit: 'kg CO₂ per kWh', type: 'number', min: 0, max: 3, optional: true, help: 'Published yearly by the Central Electricity Authority. CO₂ estimates stay hidden until you set it.' },
    { name: 'default_building_id', label: 'Open with this building', type: 'select', optional: true, options: [['', 'Most recent'], ...buildings.map((b) => [String(b.id), b.name] as const)] },
    { name: 'reduce_motion', label: 'Keep the 3D studio still', type: 'checkbox' },
  ], [buildings])
  if (!user || settings.isPending) return <Loading />
  if (settings.error) return <Problem error={settings.error} />
  const s = settings.data
  return (
    <>
      <PageHead title="Settings">{user.email}</PageHead>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel title="Profile"><SchemaForm fields={PROFILE} initial={user} submit="Save profile" done="Profile saved." onSubmit={async (v) => qc.setQueryData(['me'], await api('/profile', 'PUT', v))} /></Panel>
        <Panel title="Energy preferences">
          <SchemaForm key={buildings.length} fields={energy} submit="Save preferences" done="Preferences saved." initial={{ ...s, default_building_id: s.default_building_id ? String(s.default_building_id) : '' }}
            onSubmit={async (v) => { qc.setQueryData(['settings'], await api('/settings', 'PUT', { ...v, default_building_id: v.default_building_id ? Number(v.default_building_id) : null })); qc.invalidateQueries({ queryKey: ['dashboard'] }) }} />
        </Panel>
        <Panel title="Password">
          <SchemaForm columns={1} fields={PASSWORD} submit="Change password" done="Password changed. Other devices were signed out." resetOnDone
            onSubmit={async ({ repeat, ...v }) => {
              if (repeat !== v.new_password) throw new ApiError(422, 'Some fields need attention.', [{ field: 'repeat', message: 'The two new passwords do not match.' }])
              await api('/auth/change-password', 'POST', v)
            }} />
        </Panel>
        <Panel title="Models in use">
          {models.error && <Problem error={models.error} />}
          <ul className="divide-y divide-line">
            {models.data?.map((m) => (
              <li key={m.key} className="flex items-start justify-between gap-4 py-3">
                <div><p className="font-semibold">{m.name}</p><p className="text-sm text-muted">{m.model_type}, version {m.version}{m.error && `. ${m.error}`}</p></div>
                <Tag tone={m.status !== 'ready' ? 'alert' : m.demo ? 'apricot' : 'mint'}>{m.status !== 'ready' ? 'Unavailable' : m.demo ? 'Demo' : 'Trained'}</Tag>
              </li>
            ))}
          </ul>
        </Panel>
        {user.role === 'admin' && <Admin />}
      </div>
    </>
  )
}
