import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { useBuildings } from '../lib/session'
import { SchemaForm, type FieldSpec, type Values } from './SchemaForm'
import { Button, ConfirmButton, Dialog, Empty, Loading, Panel, Problem } from './ui'

export const useRecords = <T,>(path: string) => useQuery({ queryKey: ['records', path], queryFn: () => api<(T & { id: number; building_id: number | null })[]>(path) })

/** Add, edit and delete for one kind of record. */
export function Records<T extends Values>({ path, title, noun, fields, initial, empty, columns, children }: {
  path: string
  title: string
  noun: string
  fields: FieldSpec[]
  initial: Values
  empty: string
  columns: (readonly [string, (row: T) => ReactNode])[]
  children?: ReactNode
}) {
  const qc = useQueryClient()
  const { building, buildings } = useBuildings()
  const [edit, setEdit] = useState<(T & { id: number; building_id: number | null }) | 'new' | null>(null)
  const { data, error, isPending } = useRecords<T>(path)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['records', path] }); qc.invalidateQueries({ queryKey: ['dashboard'] }) }
  const remove = useMutation({ mutationFn: (id: number) => api(`${path}/${id}`, 'DELETE'), onSuccess: refresh })
  const save = async (v: Values) => {
    if (edit === 'new') await api(path, 'POST', { ...v, building_id: building?.id ?? null })
    else await api(`${path}/${edit!.id}`, 'PUT', { ...v, building_id: edit!.building_id })
    refresh()
    setEdit(null)
  }
  const add = <Button small onClick={() => setEdit('new')}>Add {noun}</Button>
  return (
    <Panel title={title} action={data?.length ? add : undefined}>
      {error && <Problem error={error} />}
      {remove.error && <Problem error={remove.error} />}
      {isPending ? <Loading /> : !data?.length ? !error && <Empty title={`No ${title.toLowerCase()} yet`} action={add}>{empty}</Empty> : (
        <>
          {children}
          <div className="relative max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[34rem] text-left">
              <thead className="sticky top-0 bg-white text-sm text-muted">
                <tr>{columns.map(([h]) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}<th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {data.map((row) => (
                  <tr key={row.id} className="border-t border-line">
                    {columns.map(([h, cell]) => <td key={h} className="py-2.5 pr-4">{cell(row)}</td>)}
                    <td className="py-2 text-right whitespace-nowrap">
                      <Button small variant="ghost" onClick={() => setEdit(row)}>Edit</Button>{' '}
                      <ConfirmButton label="Delete" confirm={`Delete ${noun}`} question={`This ${noun} will be permanently deleted.`} onConfirm={() => remove.mutate(row.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Dialog title={edit === 'new' ? `Add ${noun}` : `Edit ${noun}`} open={!!edit} onClose={() => setEdit(null)}>
        {buildings.length > 1 && edit === 'new' && <p className="mb-4 text-sm text-muted">This will be saved for {building?.name}.</p>}
        <SchemaForm fields={fields} initial={edit === 'new' || !edit ? initial : edit} submit={edit === 'new' ? `Add ${noun}` : 'Save changes'} onSubmit={save} />
      </Dialog>
    </Panel>
  )
}
