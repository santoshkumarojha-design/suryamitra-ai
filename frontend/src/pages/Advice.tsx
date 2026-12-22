import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, Choice, Empty, Loading, PageHead, Panel, Problem, Tag } from '../components/ui'
import { api } from '../lib/api'
import type { Recommendation } from '../lib/types'

const PRIORITY = { high: ['Do first', 'alert'], medium: ['Worth doing', 'apricot'], low: ['When you have time', 'mint'] } as const
const UNITS: [RegExp, string][] = [[/_kwh$/, ' kWh'], [/_pct$/, '%'], [/_deg$/, '°']]
const evidence = (k: string, v: string | number) => {
  const unit = UNITS.find(([r]) => r.test(k))
  const label = (unit ? k.replace(unit[0], '') : k).replaceAll('_', ' ')
  return `${label[0].toUpperCase()}${label.slice(1)}: ${typeof v === 'number' ? v.toLocaleString('en-IN') : v}${unit?.[1] ?? ''}`
}

export default function Advice() {
  const qc = useQueryClient()
  const [show, setShow] = useState<Recommendation['status']>('open')
  const { data, error, isPending } = useQuery({ queryKey: ['advice'], queryFn: () => api<Recommendation[]>('/recommendations/refresh', 'POST') })
  const set = useMutation({
    mutationFn: ({ id, status }: { id: number; status: Recommendation['status'] }) => api(`/recommendations/${id}`, 'PATCH', { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['advice'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) },
  })
  const rows = data?.filter((r) => r.status === show) ?? []
  return (
    <>
      <PageHead title="Recommendations" action={<Choice label="Show" value={show} onChange={setShow} options={[['open', 'Open'], ['done', 'Done'], ['dismissed', 'Dismissed']]} />}>Suggestions from fixed rules applied to your own records. Each one shows the figures behind it.</PageHead>
      {(error ?? set.error) && <Problem error={(error ?? set.error)!} />}
      {isPending ? <Loading /> : !rows.length ? (
        <Empty title={show === 'open' ? 'Nothing to suggest right now' : `Nothing ${show}`}>{show === 'open' && 'Add appliances, daily readings or a building, and suggestions will appear when the numbers point to one.'}</Empty>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <li key={r.id}>
              <Panel>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-2xl">
                    <Tag tone={PRIORITY[r.priority][1]}>{PRIORITY[r.priority][0]}</Tag>
                    <h2 className="mt-3 text-xl">{r.title}</h2>
                    <p className="mt-1.5 leading-relaxed text-muted">{r.body}</p>
                    <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm font-medium">{Object.entries(r.evidence).map(([k, v]) => <li key={k}>{evidence(k, v)}</li>)}</ul>
                  </div>
                  <div className="flex gap-2">
                    {show === 'open' ? (
                      <><Button small busy={set.isPending && set.variables.id === r.id} onClick={() => set.mutate({ id: r.id, status: 'done' })}>Mark done</Button><Button small variant="plain" onClick={() => set.mutate({ id: r.id, status: 'dismissed' })}>Dismiss</Button></>
                    ) : <Button small variant="plain" onClick={() => set.mutate({ id: r.id, status: 'open' })}>Reopen</Button>}
                  </div>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
