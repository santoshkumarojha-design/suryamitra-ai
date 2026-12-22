import { useEffect, useId, useRef, useState } from 'react'
import { clock } from '../lib/format'

/**
 * The product's signature control: the sun's real path over the roof, dragged to change the time of day.
 * The visible sun is drawn in SVG; a native range input on top gives keyboard and screen reader support.
 */
export function SunArc({ hour, onChange, elevationAt, dark, label = 'Time of day' }: {
  hour: number
  onChange: (h: number) => void
  elevationAt: (hour: number) => number
  dark?: boolean
  label?: string
}) {
  const id = useId()
  const [from, to] = [4, 20]
  // Drawn at its real width, so the labels stay readable on a phone.
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(560)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))))
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const H = 116
  const x = (h: number) => 16 + ((h - from) / (to - from)) * (W - 32)
  const y = (h: number) => 92 - Math.max(-8, elevationAt(h)) * 0.86
  const steps = Array.from({ length: 65 }, (_, i) => from + (i * (to - from)) / 64)
  const path = steps.map((h, i) => `${i ? 'L' : 'M'}${x(h).toFixed(1)} ${y(h).toFixed(1)}`).join('')
  const up = elevationAt(hour) > 0
  const ink = dark ? '#F8FAF5' : '#145A42'
  return (
    <div ref={box} className="relative select-none">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" height={H} aria-hidden>
        <defs>
          <clipPath id={`${id}-day`}>
            <rect x="0" y="0" width={x(hour)} height="92" />
          </clipPath>
        </defs>
        <line x1="0" x2={W} y1="92" y2="92" stroke={ink} strokeOpacity="0.35" />
        <path d={path} fill="none" stroke={ink} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="3 6" />
        <path d={path} fill="none" stroke="#F59E0B" strokeWidth="3" clipPath={`url(#${id}-day)`} />
        {[6, 9, 12, 15, 18].map((h) => (
          <text key={h} x={x(h)} y="111" textAnchor="middle" fontSize="13" fill={ink} fillOpacity="0.85">
            {clock(h)}
          </text>
        ))}
        <circle cx={x(hour)} cy={y(hour)} r="19" fill="#FACC15" fillOpacity={up ? 0.28 : 0} />
        <circle cx={x(hour)} cy={y(hour)} r="11" fill={up ? '#F59E0B' : '#7B827D'} stroke="#fff" strokeWidth="2.5" />
      </svg>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={clock(hour)}
        min={from}
        max={to}
        step={0.25}
        value={hour}
        onChange={(e) => onChange(Number(e.target.value))}
        className="peer absolute inset-0 h-full w-full cursor-grab opacity-0 active:cursor-grabbing"
      />
      <div className="pointer-events-none absolute inset-0 rounded-xl peer-focus-visible:outline-3 peer-focus-visible:outline-sun" />
    </div>
  )
}
