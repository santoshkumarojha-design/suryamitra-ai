import type { ReactNode } from 'react'
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { num } from '../lib/format'

/** Colour belongs to the thing measured, everywhere in the product. Checked for colour-blind separation. */
export const SERIES = { solar: '#F59E0B', home: '#16845B', grid: '#B4532A' } as const
const INK = '#5a625c'

export type Series = { key: string; label: string; color: string; kind?: 'area' | 'line' | 'bar' }

export function Chart({ title, note, data, x, series, unit, height = 260, zero, action, format = (v) => num(v, 2) }: {
  title: string
  note?: ReactNode
  data: Record<string, unknown>[]
  x: string
  series: Series[]
  unit: string
  height?: number
  zero?: boolean
  action?: ReactNode
  format?: (v: number) => string
}) {
  const barsOnly = series.every((s) => s.kind === 'bar')
  const Frame = barsOnly ? BarChart : ComposedChart
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <p className="font-display font-bold">{title}</p>
          <p className="text-sm text-muted">
            {unit}
            {note && <>. {note}</>}
          </p>
        </div>
        {series.length > 1 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span aria-hidden className="h-2.5 w-4 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
        )}
        {action}
      </figcaption>
      <div style={{ height }} role="img" aria-label={`${title}, in ${unit}. The same data is in the table below.`}>
        <ResponsiveContainer width="100%" height="100%">
          <Frame data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="#e6ebe5" />
            <XAxis dataKey={x} tickLine={false} axisLine={{ stroke: '#c9d1c9' }} tick={{ fill: INK, fontSize: 12 }} minTickGap={18} />
            <YAxis
              width={52}
              domain={unit === '%' ? [0, 100] : undefined}
              tickLine={false}
              axisLine={false}
              tick={{ fill: INK, fontSize: 12 }}
              tickFormatter={(v: number) => Intl.NumberFormat('en-IN', { notation: 'compact' }).format(v)}
            />
            {zero && <ReferenceLine y={0} stroke="#7b827d" />}
            <Tooltip
              cursor={barsOnly ? { fill: '#e8f5ec' } : { stroke: '#7b827d' }}
              contentStyle={{ borderRadius: 12, border: '1px solid #dfe6de', fontSize: 14, color: '#252b27' }}
              itemStyle={{ color: '#252b27' }}
              formatter={(v, name) => [typeof v === 'number' ? format(v) : 'No data', name]}
            />
            {series.map((s) =>
              s.kind === 'bar' ? (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              ) : s.kind === 'area' ? (
                <Area key={s.key} dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.18} strokeWidth={2} type="monotone" isAnimationActive={false} />
              ) : (
                <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={data.length < 3} type="monotone" isAnimationActive={false} />
              ),
            )}
          </Frame>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-sm">
        <summary className="text-muted">Show as table</summary>
        <div className="relative mt-2 max-h-64 overflow-auto rounded-lg border border-line">
          <table className="w-full text-right">
            <thead className="sticky top-0 bg-mint">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left">
                  {x === 'hour' ? 'Hour' : x[0].toUpperCase() + x.slice(1)}
                </th>
                {series.map((s) => (
                  <th scope="col" key={s.key} className="px-3 py-1.5">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="figure-num">
              {data.map((row, i) => (
                <tr key={i} className="border-t border-line">
                  <th scope="row" className="px-3 py-1 text-left font-normal">
                    {String(row[x])}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1">
                      {typeof row[s.key] === 'number' ? format(row[s.key] as number) : 'No data'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
