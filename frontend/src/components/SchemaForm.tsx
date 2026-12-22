import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { ApiError } from '../lib/api'
import { Button, cx, inputClass, Notice } from './ui'

export type FieldSpec = {
  name: string
  label: string
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'select' | 'textarea' | 'checkbox'
  options?: readonly (readonly [string, string])[]
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  integer?: boolean
  optional?: boolean
  unit?: string
  help?: string
  group?: string
  wide?: boolean
  placeholder?: string
  autoComplete?: string
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Values = Record<string, any>

function fieldSchema(f: FieldSpec) {
  if (f.type === 'checkbox') return z.boolean()
  if (f.type === 'number') {
    let n = z.number({ error: 'Enter a number.' })
    if (f.integer) n = n.int('Enter a whole number.')
    if (f.min !== undefined) n = n.min(f.min, `Enter ${f.min} or more.`)
    if (f.max !== undefined) n = n.max(f.max, `Enter ${f.max} or less.`)
    const parse = (v: unknown) => (v === '' || v === null || v === undefined ? (f.optional ? null : undefined) : Number(v))
    return z.preprocess(parse, f.optional ? n.nullable() : n)
  }
  let s = z.string().trim()
  if (!f.optional) s = s.min(f.minLength ?? 1, f.minLength ? `Use at least ${f.minLength} characters.` : 'This is required.')
  if (f.maxLength) s = s.max(f.maxLength, `Use ${f.maxLength} characters or fewer.`)
  if (f.type === 'email') s = s.regex(/^\S+@\S+\.\S+$/, 'Enter a valid email address.')
  return f.optional ? s.transform((v) => v || null) : s
}

export function SchemaForm({ fields, initial, submit, onSubmit, children, columns = 2, done, resetOnDone }: {
  fields: FieldSpec[]
  initial?: Values
  submit: string
  onSubmit: (values: Values) => Promise<unknown>
  children?: ReactNode
  columns?: 1 | 2 | 3
  done?: string
  resetOnDone?: boolean
}) {
  const uid = useId()
  const [saved, setSaved] = useState(false)
  const schema = useMemo(() => z.object(Object.fromEntries(fields.map((f) => [f.name, fieldSchema(f)]))), [fields])
  const defaults = Object.fromEntries(fields.map((f) => [f.name, initial?.[f.name] ?? (f.type === 'checkbox' ? false : '')]))
  const form = useForm<Values>({ resolver: zodResolver(schema) as never, defaultValues: defaults })
  const { errors, isSubmitting } = form.formState

  const send = form.handleSubmit(async (values) => {
    setSaved(false)
    try {
      await onSubmit(values)
      setSaved(true)
      if (resetOnDone) form.reset()
    } catch (e) {
      const known = new Set(fields.map((f) => f.name))
      const list = e instanceof ApiError ? e.errors : []
      for (const err of list) {
        const name = err.field.split('.').pop()!
        if (known.has(name)) form.setError(name, { message: err.message })
      }
      const other = list.filter((x) => !known.has(x.field.split('.').pop()!)).map((x) => x.message)
      form.setError('root', { message: [(e as Error).message, ...other].join(' ') })
    }
  })

  const groups = [...new Set(fields.map((f) => f.group))]
  const control = (f: FieldSpec) => {
    const id = `${uid}-${f.name}`
    const error = errors[f.name]?.message as string | undefined
    const describe = cx(f.help && `${id}-help`, error && `${id}-error`) || undefined
    const common = { id, 'aria-invalid': !!error, 'aria-describedby': describe, ...form.register(f.name) }
    if (f.type === 'checkbox')
      return (
        <label key={f.name} htmlFor={id} className="col-span-full flex items-center gap-3 text-[0.95rem]">
          <input type="checkbox" className="size-5 accent-leaf" {...common} /> {f.label}
        </label>
      )
    return (
      <div key={f.name} className={cx(f.wide && 'col-span-full')}>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
          {f.label}
          {f.unit && <span className="font-normal text-muted"> ({f.unit})</span>}
          {f.optional && <span className="font-normal text-muted">, optional</span>}
        </label>
        {f.type === 'select' ? (
          <select className={inputClass} {...common}>
            {!f.options?.some(([v]) => v === '') && !initial?.[f.name] && <option value="">Choose</option>}
            {f.options?.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        ) : f.type === 'textarea' ? (
          <textarea rows={5} className={cx(inputClass, 'py-2.5')} {...common} />
        ) : (
          <input
            type={f.type ?? 'text'}
            step={f.type === 'number' ? 'any' : undefined}
            placeholder={f.placeholder}
            autoComplete={f.autoComplete}
            className={inputClass}
            {...common}
          />
        )}
        {f.help && (
          <p id={`${id}-help`} className="mt-1 text-sm text-muted">
            {f.help}
          </p>
        )}
        {error && (
          <p id={`${id}-error`} className="mt-1 text-sm font-medium text-alert">
            {error}
          </p>
        )}
      </div>
    )
  }
  const grid = cx('grid items-start gap-x-4 gap-y-5', columns > 1 && 'sm:grid-cols-2', columns === 3 && 'xl:grid-cols-3')

  return (
    <form onSubmit={send} noValidate className="space-y-6">
      {groups.map((g) =>
        g ? (
          <fieldset key={g}>
            <legend className="mb-3 font-display text-base font-bold">{g}</legend>
            <div className={grid}>{fields.filter((f) => f.group === g).map(control)}</div>
          </fieldset>
        ) : (
          <div key="main" className={grid}>
            {fields.filter((f) => !f.group).map(control)}
          </div>
        ),
      )}
      {children}
      {errors.root && <Notice kind="error">{errors.root.message}</Notice>}
      {saved && done && !isSubmitting && <Notice kind="ok">{done}</Notice>}
      <Button type="submit" busy={isSubmitting}>
        {submit}
      </Button>
    </form>
  )
}
