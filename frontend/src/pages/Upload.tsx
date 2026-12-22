import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2, UploadCloud } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Button, cx, inputClass, LinkButton, Loading, NeedsBuilding, Notice, PageHead, Panel, Problem, Tag } from '../components/ui'
import { api, upload } from '../lib/api'
import { dateTime, num } from '../lib/format'
import { useBuildings } from '../lib/session'
import type { Building } from '../lib/types'

const VIEWS = [['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['rooftop', 'Rooftop'], ['angled', 'Angled']] as const
type Img = { id: number; view: string; original_name: string; size_bytes: number; width: number; height: number }
type Job = {
  id: number; status: string; stage: string; progress: number; attempts: number; message: string | null; has_output: boolean; updated_at: string
  details: { images: { id: number; name: string; issues: string[] }[]; missing_views: string[] } | null
}
type Item = { key: string; name: string; url: string; progress: number; error?: string }
const STATUS: Record<string, [string, 'mint' | 'apricot' | 'alert']> = {
  queued: ['Waiting', 'mint'], running: ['Running', 'mint'], needs_external_processing: ['Needs outside processing', 'apricot'],
  awaiting_review: ['Ready to review', 'apricot'], completed: ['Completed', 'mint'], failed: ['Stopped', 'alert'],
}
const PIPELINE = [['image_validation', 'Check photos'], ['image_processing', 'Prepare photos'], ['reconstruction', 'Build geometry'], ['mesh_cleanup', 'Clean and export'], ['manual_review', 'Your review']] as const

function Photos({ b }: { b: Building }) {
  const qc = useQueryClient()
  const key = ['images', b.id]
  const { data, error } = useQuery({ queryKey: key, queryFn: () => api<Img[]>(`/buildings/${b.id}/images`) })
  const [view, setView] = useState('front')
  const [items, setItems] = useState<Item[]>([])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  useEffect(() => { const u = urls.current; return () => u.forEach(URL.revokeObjectURL) }, [])
  const remove = useMutation({ mutationFn: (id: number) => api(`/images/${id}`, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: key }) })

  const add = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      const id = crypto.randomUUID()
      const patch = (p: Partial<Item>) => setItems((all) => all.map((i) => (i.key === id ? { ...i, ...p } : i)))
      const ok = ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
      const error = !ok ? 'Use a JPEG, PNG or WebP photo.' : f.size > 12 * 1024 * 1024 ? 'This file is larger than 12 MB.' : undefined
      const url = ok ? URL.createObjectURL(f) : ''
      if (url) urls.current.add(url)
      setItems((all) => [...all, { key: id, name: f.name, url, progress: 0, error }])
      if (error) continue
      try {
        await upload(`/buildings/${b.id}/images`, f, { view }, (progress) => patch({ progress }))
        await qc.invalidateQueries({ queryKey: key })
        setItems((all) => all.filter((i) => i.key !== id))
      } catch (e) {
        patch({ error: (e as Error).message })
      }
    }
    qc.invalidateQueries({ queryKey: ['buildings'] })
  }
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }

  return (
    <Panel title="Photos">
      <div onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={cx('rounded-2xl border-2 border-dashed p-7 text-center transition-colors', over ? 'border-leaf bg-mint' : 'border-stone/50')}>
        <UploadCloud className="mx-auto text-leaf" size={34} aria-hidden />
        <p className="mt-2 font-semibold">Drop photos here</p>
        <p className="text-sm text-muted">JPEG, PNG or WebP, up to 12 MB each</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <select aria-label="Which side these photos show" className={cx(inputClass, 'w-auto!')} value={view} onChange={(e) => setView(e.target.value)}>
            {VIEWS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
          <Button variant="plain" onClick={() => input.current?.click()}>Choose photos</Button>
          <input ref={input} type="file" aria-label="Choose photos" hidden multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        </div>
      </div>
      {items.length > 0 && (
        <ul className="mt-4 space-y-2">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 rounded-xl bg-paper p-2 text-sm">
              {i.url ? <img src={i.url} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className="size-11 rounded-lg object-cover" /> : <span className="size-11 rounded-lg bg-line" />}
              <div className="min-w-0 flex-1">
                <p className="truncate">{i.name}</p>
                {i.error ? <p className="text-alert">{i.error}</p> : <progress className="h-1.5 w-full accent-leaf" max={100} value={i.progress} aria-label={`Uploading ${i.name}`} />}
              </div>
              {i.error && <Button small variant="ghost" onClick={() => setItems((a) => a.filter((x) => x.key !== i.key))}>Dismiss</Button>}
            </li>
          ))}
        </ul>
      )}
      {(error || remove.error) && <div className="mt-4"><Problem error={(error ?? remove.error)!} /></div>}
      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {data?.map((i) => (
          <li key={i.id} className="group relative overflow-hidden rounded-xl bg-line">
            <img src={`/api/images/${i.id}/file`} alt={`${VIEWS.find(([v]) => v === i.view)?.[1]} photo, ${i.original_name}`} loading="lazy" className="aspect-4/3 w-full object-cover" />
            <span className="absolute bottom-2 left-2"><Tag>{VIEWS.find(([v]) => v === i.view)?.[1]}</Tag></span>
            <button type="button" aria-label={`Delete ${i.original_name}`} disabled={remove.isPending} onClick={() => remove.mutate(i.id)} className="absolute top-2 right-2 rounded-lg bg-white p-2 text-alert hover:bg-apricot"><Trash2 size={16} /></button>
          </li>
        ))}
      </ul>
      {data?.length === 0 && !items.length && <p className="mt-4 text-sm text-muted">No photos yet. For a 3D model, take at least 8 that overlap, walking all the way round.</p>}
    </Panel>
  )
}

function Jobs({ b }: { b: Building }) {
  const qc = useQueryClient()
  const key = ['jobs', b.id]
  const jobs = useQuery({
    queryKey: key, queryFn: () => api<Job[]>(`/buildings/${b.id}/jobs`),
    refetchInterval: (q) => (q.state.data?.some((j) => j.status === 'queued' || j.status === 'running') ? 4000 : false),
  })
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api<{ available: boolean; missing: string[]; minimum_images: number }>('/reconstruction/tools') })
  const run = useMutation({ mutationFn: (path: string) => api(path, 'POST'), onSuccess: () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['buildings'] }) } })
  const job = jobs.data?.[0]
  const stage = PIPELINE.findIndex(([s]) => s === job?.stage)
  const stopped = job && ['failed', 'needs_external_processing'].includes(job.status)
  return (
    <Panel title="Build a 3D model from photos" action={job && <Tag tone={STATUS[job.status][1]}>{STATUS[job.status][0]}</Tag>}>
      {tools.data && !tools.data.available && (
        <Notice kind="warn" className="mb-4">This server does not have {tools.data.missing.join(', ')}. Photos can be checked here, but the model itself has to be made elsewhere and uploaded below.</Notice>
      )}
      {jobs.isPending && <Loading />}
      {job && (
        <>
          <ol className="space-y-2.5">
            {PIPELINE.map(([s, label], i) => {
              const done = job.status === 'completed' || i < stage || (i === 0 && job.status === 'needs_external_processing')
              const here = i === stage && !done
              return (
                <li key={s} className={cx('flex items-center gap-3', !done && !here && 'text-muted')}>
                  <span aria-hidden className={cx('size-3 rounded-full', done ? 'bg-leaf' : here ? (stopped ? 'bg-alert' : 'bg-sun') : 'bg-line')} />
                  {label}<span className="sr-only">{done ? 'done' : here ? 'current' : 'not started'}</span>
                </li>
              )
            })}
          </ol>
          <progress className="mt-4 h-2 w-full accent-leaf" max={100} value={job.progress} aria-label="Job progress" />
          {job.message && <p className="mt-2">{job.message}</p>}
          <p className="mt-1 text-sm text-muted">Attempt {job.attempts}, updated {dateTime(job.updated_at)}</p>
          {job.details && (job.details.missing_views.length > 0 || job.details.images.some((i) => i.issues.length)) && (
            <details className="mt-3 text-sm">
              <summary className="font-semibold text-forest">Photo check results</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
                {job.details.missing_views.length > 0 && <li>No photo for: {job.details.missing_views.join(', ')}</li>}
                {job.details.images.filter((i) => i.issues.length).map((i) => <li key={i.id}>{i.name}: {i.issues.join(' ')}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
      {run.error && <div className="mt-4"><Problem error={run.error} /></div>}
      <div className="mt-5 flex flex-wrap gap-3">
        {job?.status === 'awaiting_review' && (
          <>
            <a className="inline-flex min-h-11 items-center rounded-xl border border-line px-5 font-semibold hover:border-leaf" href={`/api/jobs/${job.id}/output`}>Download to inspect</a>
            <Button busy={run.isPending} onClick={() => run.mutate(`/jobs/${job.id}/approve`)}>Approve model</Button>
          </>
        )}
        {stopped && <Button variant="plain" busy={run.isPending} onClick={() => run.mutate(`/jobs/${job.id}/retry`)}>Check again</Button>}
        {(!job || job.status === 'completed') && !jobs.isPending && <Button busy={run.isPending} onClick={() => run.mutate(`/buildings/${b.id}/jobs`)}>Check photos and start</Button>}
      </div>
    </Panel>
  )
}

function Model({ b }: { b: Building }) {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [pct, setPct] = useState(0)
  const send = useMutation({ mutationFn: (f: File) => upload(`/buildings/${b.id}/model`, f, {}, setPct), onSuccess: () => qc.invalidateQueries({ queryKey: ['buildings'] }) })
  const drop = useMutation({ mutationFn: () => api(`/buildings/${b.id}/model`, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: ['buildings'] }) })
  const error = send.error ?? drop.error
  return (
    <Panel title="Use an existing 3D model">
      <p className="text-muted">{b.has_model ? `A ${b.model_source} model is in use for this building.` : 'If you have a GLB file from a survey or another tool, upload it to see it in the studio.'}</p>
      {send.isPending && <progress className="mt-3 h-2 w-full accent-leaf" max={100} value={pct} aria-label="Uploading model" />}
      {error && <div className="mt-3"><Problem error={error} /></div>}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="plain" busy={send.isPending} onClick={() => input.current?.click()}>{b.has_model ? 'Replace GLB' : 'Upload GLB'}</Button>
        <input ref={input} type="file" aria-label="Choose a GLB file" hidden accept=".glb,model/gltf-binary" onChange={(e) => { const f = e.target.files?.[0]; if (f) send.mutate(f); e.target.value = '' }} />
        {b.has_model && <><LinkButton to="/app/studio">View in studio</LinkButton><Button variant="danger" busy={drop.isPending} onClick={() => drop.mutate()}>Remove</Button></>}
      </div>
      <p className="mt-3 text-sm text-muted">Up to 60 MB. {num(b.roof_length_m, 1)} × {num(b.roof_width_m, 1)} m is still used for panel layout.</p>
    </Panel>
  )
}

export default function Upload() {
  const { building: b } = useBuildings()
  return (
    <>
      <PageHead title="Upload photos">Photos and models are private to your account.</PageHead>
      <NeedsBuilding>
        {b && <div key={b.id} className="grid items-start gap-5 xl:grid-cols-2"><Photos b={b} /><div className="space-y-5"><Jobs b={b} /><Model b={b} /></div></div>}
      </NeedsBuilding>
    </>
  )
}
