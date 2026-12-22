import { animate, AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, FlaskConical, Info, Loader2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { useBuildings } from '../lib/session'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

const VARIANTS = {
  primary: 'bg-leaf text-white hover:bg-forest',
  sun: 'bg-sun text-ink hover:bg-glow',
  plain: 'border border-line bg-white text-ink hover:border-leaf',
  ghost: 'text-forest hover:bg-mint',
  danger: 'border border-line bg-white text-alert hover:border-alert',
}
type Look = { variant?: keyof typeof VARIANTS; small?: boolean }
const look = ({ variant = 'primary', small }: Look) =>
  cx(
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
    small ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-5 text-[0.95rem]',
    VARIANTS[variant],
  )

export function Button({ variant, small, busy, children, className, ...rest }: Look & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled} aria-busy={busy} className={cx(look({ variant, small }), className)}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function LinkButton({ variant, small, className, ...rest }: Look & LinkProps) {
  return <Link {...rest} className={cx(look({ variant, small }), typeof className === 'string' && className)} />
}

export function Panel({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx('min-w-0 rounded-panel border border-line/70 bg-white p-5 shadow-lift sm:p-6', className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function PageHead({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {children && <p className="mt-2 max-w-2xl text-muted">{children}</p>}
      </div>
      {action}
    </header>
  )
}

/** Counts from the old value to the new one, so a changed number is noticed. */
export function Counter({ value, digits = 0, format }: { value: number; digits?: number; format?: (v: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const from = useRef(value)
  const still = useReducedMotion()
  const show = format ?? ((v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: digits }))
  const latest = useRef(show)
  latest.current = show
  useEffect(() => {
    const run = animate(from.current, value, {
      duration: still ? 0 : 0.7,
      ease: 'easeOut',
      onUpdate: (v) => {
        from.current = v
        if (ref.current) ref.current.textContent = latest.current(v)
      },
    })
    return () => run.stop()
  }, [value, still])
  // React must not write the new value itself, or it would flash before the count starts.
  const [first] = useState(() => show(value))
  return (
    <span className="relative">
      <span ref={ref} aria-hidden>{first}</span>
      <span className="sr-only">{show(value)}</span>
    </span>
  )
}

export function Stat({ label, value, unit, digits, note, format }: {
  label: string
  value: number | null | undefined
  unit?: string
  digits?: number
  note?: ReactNode
  format?: (v: number) => string
}) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className="figure-num mt-1 text-2xl font-bold">
        {value === null || value === undefined ? (
          <span className="text-base font-medium text-muted">No data yet</span>
        ) : (
          <>
            <Counter value={value} digits={digits} format={format} />
            {unit && <span className="ml-1 text-base font-medium text-muted">{unit}</span>}
          </>
        )}
      </p>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  )
}

const NOTICE = {
  info: ['bg-mint text-forest', Info],
  demo: ['bg-apricot text-amber-ink', FlaskConical],
  warn: ['bg-apricot text-amber-ink', AlertTriangle],
  error: ['bg-[#fdeceA] text-alert', AlertTriangle],
  ok: ['bg-mint text-forest', CheckCircle2],
} as const

export function Notice({ kind = 'info', children, className }: { kind?: keyof typeof NOTICE; children: ReactNode; className?: string }) {
  const [style, Icon] = NOTICE[kind]
  return (
    <div role={kind === 'error' ? 'alert' : undefined} className={cx('flex gap-3 rounded-xl px-4 py-3 text-sm leading-relaxed', style, className)}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  )
}

export const Tag = ({ children, tone = 'mint' }: { children: ReactNode; tone?: 'mint' | 'apricot' | 'alert' }) => (
  <span
    className={cx(
      'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-medium whitespace-nowrap',
      tone === 'mint' && 'bg-mint text-forest',
      tone === 'apricot' && 'bg-apricot text-amber-ink',
      tone === 'alert' && 'bg-[#fdeceA] text-alert',
    )}
  >
    {children}
  </span>
)

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <p role="status" className="flex items-center gap-2 py-8 text-muted">
    <Loader2 size={18} className="animate-spin" aria-hidden /> {label}
  </p>
)

export const Problem = ({ error, retry }: { error: Error; retry?: () => void }) => (
  <Notice kind="error">
    {error.message}
    {retry && (
      <button type="button" className="ml-2 font-semibold underline" onClick={retry}>
        Try again
      </button>
    )}
  </Notice>
)

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-panel border border-dashed border-stone/50 px-6 py-10 text-center">
      <h3 className="text-lg">{title}</h3>
      {children && <p className="mx-auto mt-2 max-w-md text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export const inputClass =
  'min-h-11 w-full rounded-lg border border-stone/60 bg-white px-3 text-[0.95rem] text-ink placeholder:text-stone focus:border-leaf aria-invalid:border-alert'

/** A labelled slider that also shows its value, for quick what-if changes. */
export function Slider({ label, value, onChange, unit = '', ...rest }: {
  label: string
  value: number
  onChange: (v: number) => void
  unit?: string
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  const id = useId()
  return (
    <div>
      <div className="flex justify-between gap-3 text-sm">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="figure-num font-semibold">
          {value.toLocaleString('en-IN')}
          {unit}
        </output>
      </div>
      <input id={id} type="range" value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 h-6 w-full" {...rest} />
    </div>
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T | null
  options: readonly (readonly [T, ReactNode])[]
  onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-xl bg-mint p-1">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={cx('min-h-9 rounded-lg px-3 text-sm font-medium transition-colors', v === value ? 'bg-white text-forest shadow-sm' : 'text-muted hover:text-forest')}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal()
    if (!open) ref.current?.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-panel bg-white p-0 text-ink backdrop:bg-ink/50"
    >
      {open && (
        <div className="p-6">
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 className="text-xl">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-2 hover:bg-mint">
              <X size={20} />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}

export function ConfirmButton({ label, question, confirm, onConfirm, busy }: {
  label: ReactNode
  question: string
  confirm: string
  onConfirm: () => void
  busy?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="danger" small onClick={() => setOpen(true)} busy={busy}>
        {label}
      </Button>
      <Dialog title={confirm} open={open} onClose={() => setOpen(false)}>
        <p className="text-muted">{question}</p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="plain" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setOpen(false)
              onConfirm()
            }}
          >
            {confirm}
          </Button>
        </div>
      </Dialog>
    </>
  )
}

export function Assumptions({ items }: { items: string[] }) {
  return (
    <details className="group text-sm">
      <summary className="font-semibold text-forest">How this was worked out</summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted">
        {items.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </details>
  )
}

export function Swap({ id, children }: { id: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

/** Renders its children only once there is a building to work with. */
export function NeedsBuilding({ children }: { children: ReactNode }) {
  const { building, loading, error } = useBuildings()
  if (loading) return <Loading />
  if (error) return <Problem error={error} />
  if (!building)
    return (
      <Empty title="Add your first building" action={<LinkButton to="/app/buildings?new=1">Add building</LinkButton>}>
        This page uses your roof size, direction and location.
      </Empty>
    )
  return children
}
