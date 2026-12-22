import { useQuery } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'framer-motion'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Chart, SERIES } from '../components/charts'
import { ContactForm } from '../components/ContactForm'
import { SunArc } from '../components/SunArc'
import { LinkButton, Problem, Slider, Stat, Tag } from '../components/ui'
import { ARTICLES, FAQ, STEPS } from '../content'
import { api } from '../lib/api'
import { clock, num, rupees } from '../lib/format'
import { sunPosition } from '../lib/sun'
import type { FinanceResult, FlowResult, LayoutResult } from '../lib/types'
import { stairRoom, type HouseSpec } from '../lib/roof'
import type { SceneHandle } from '../three/Scene'

const Scene = lazy(() => import('../three/Scene'))

const PLACE = { latitude: 23.02, longitude: 72.57 }
const HOUSE: HouseSpec = { length: 11, width: 9, floors: 2, height: 6.6, roofType: 'flat', roofTilt: 0, orientation: 180 }
/** A fixed layout, so the first view needs no server. The planner further down uses the real one. */
const GRID = {
  portrait: true, across_m: 1.13, slope_m: 2.1, row_gap_m: 0.8,
  panels: [1.35, -1.4].flatMap((y, r) => Array.from({ length: r ? 5 : 8 }, (_, i) => ({ x: r ? -0.6 + i * 1.2 : -4.2 + i * 1.2, y: y + 0.4 }))),
}
const KW = (GRID.panels.length * 550) / 1000
const at = (h: number) => sunPosition(PLACE.latitude, 80, h)

function Hero() {
  const still = !!useReducedMotion()
  const [hour, setHour] = useState(still ? 10.5 : 5.75)
  const touched = useRef(still)
  const scene = useRef<SceneHandle>(null)
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1024px)').matches)

  useEffect(() => {
    const q = matchMedia('(min-width: 1024px)')
    const f = () => setWide(q.matches)
    q.addEventListener('change', f)
    return () => q.removeEventListener('change', f)
  }, [])
  // One sunrise when the page opens. It stops for good as soon as the visitor takes the sun.
  useEffect(() => {
    if (still) return
    let id = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0 - 500) / 4200))
      if (touched.current) return
      setHour(5.75 + (1 - (1 - p) ** 3) * 4.5)
      if (p < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [still])

  const sun = at(hour)
  const output = Math.max(0, Math.sin((sun.elevation * Math.PI) / 180))
  const kw = KW * output * 0.82
  const flows = { solar: kw, load: 1.2, charge: 0, discharge: 0, export: Math.max(0, kw - 1.2), import: Math.max(0, 1.2 - kw) }

  return (
    <section className="relative isolate overflow-hidden bg-[#fff0d2] lg:h-[calc(100svh-4rem)] lg:min-h-[42rem]">
      <div className="touch-scroll relative order-2 h-[25rem] lg:absolute lg:inset-0 lg:h-auto">
        <Suspense fallback={null}>
          <Scene spec={HOUSE} grid={GRID} tilt={15} sun={sun} output={output} kwEach={kw / GRID.panels.length} flows={flows} still={still} autoRotate wheelZoom={false} shift={wide ? 0.2 : 0} distance={1.95} lift={0.17} handle={scene} />
        </Suspense>
        <div className="absolute top-4 right-4 flex flex-col gap-1.5">
          {([['Zoom in', Plus, () => scene.current?.zoom(0.82)], ['Zoom out', Minus, () => scene.current?.zoom(1.22)], ['Reset view', RotateCcw, () => scene.current?.reset()]] as const).map(([label, Icon, run]) => (
            <button key={label} type="button" aria-label={label} title={label} onClick={run} className="grid size-10 place-items-center rounded-lg bg-white/90 text-forest shadow-lift hover:bg-white">
              <Icon size={18} />
            </button>
          ))}
        </div>
      </div>
      <div className="pointer-events-none relative mx-auto flex h-full max-w-7xl flex-col justify-between px-5 pt-10 lg:pt-[9vh]">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="pointer-events-auto max-w-[34rem] rounded-3xl bg-paper/88 p-6 backdrop-blur-sm sm:p-8">
          <h1 className="text-[2.6rem] leading-[1.04] font-extrabold tracking-[-0.035em] text-forest sm:text-6xl">
            Your Roof.
            <br />
            Your Energy.
            <br />
            Your Future.
          </h1>
          <p className="mt-5 text-lg leading-relaxed">
            Experience intelligent rooftop solar management with AI-powered generation predictions, interactive 3D digital twins and smart household energy monitoring.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#planner" className="inline-flex min-h-11 items-center rounded-xl bg-leaf px-5 font-semibold text-white hover:bg-forest">Explore Solar Potential</a>
            <LinkButton variant="sun" to="/register">Get Started</LinkButton>
          </div>
        </motion.div>
        <div className="pointer-events-auto mt-6 mb-5 grid items-end gap-x-8 gap-y-3 rounded-2xl bg-forest/92 px-5 pt-4 pb-3 text-paper lg:ml-auto lg:w-[46rem] lg:grid-cols-[1fr_11rem]">
          <SunArc dark hour={hour} elevationAt={(h) => at(h).elevation} label="Move the sun" onChange={(h) => { touched.current = true; setHour(h) }} />
          <dl className="grid grid-cols-3 gap-x-4 gap-y-1 pb-3 text-sm lg:grid-cols-1">
            <div className="lg:flex lg:justify-between"><dt className="text-paper/75">Time</dt><dd className="figure-num text-base font-semibold">{clock(hour)}</dd></div>
            <div className="lg:flex lg:justify-between"><dt className="text-paper/75">Sun height</dt><dd className="figure-num text-base font-semibold">{Math.max(0, Math.round(sun.elevation))}°</dd></div>
            <div className="lg:flex lg:justify-between"><dt className="text-paper/75">Output</dt><dd className="figure-num text-base font-semibold text-glow">{kw.toFixed(1)} kW</dd></div>
          </dl>
          <p className="col-span-full pb-1 text-sm text-paper/75">Drag the sun. This is an example {KW.toFixed(1)} kW home in Ahmedabad, with simulated output.</p>
        </div>
      </div>
    </section>
  )
}

const Wrap = ({ id, children, className = '' }: { id?: string; children: ReactNode; className?: string }) => (
  <section id={id} className={className}>
    <div className="mx-auto max-w-7xl px-5 py-20 sm:py-24">{children}</div>
  </section>
)
const Lead = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="max-w-xl">
    <h2 className="text-3xl leading-tight sm:text-4xl">{title}</h2>
    <p className="mt-4 text-lg leading-relaxed text-muted">{children}</p>
  </div>
)

/** A plan of the roof, drawn from the same layout service the studio uses. */
function RoofPlan({ length, width, r }: { length: number; width: number; r: LayoutResult }) {
  const g = r.layout
  const deep = g.slope_m * Math.cos((r.tilt_deg * Math.PI) / 180)
  const room = stairRoom(length, width)
  return (
    <svg viewBox={`${-length / 2 - 0.6} ${-width / 2 - 0.6} ${length + 1.2} ${width + 1.2}`} className="max-h-[23rem] w-full" role="img" aria-label={`Roof plan with ${r.panel_count} panels`}>
      <rect x={-length / 2 - 0.2} y={-width / 2 - 0.2} width={length + 0.4} height={width + 0.4} rx="0.2" fill="#e9b872" />
      <rect x={-length / 2} y={-width / 2} width={length} height={width} fill="#ded8ca" />
      {room && <rect x={room.x - room.width / 2} y={room.y - room.depth / 2} width={room.width} height={room.depth} fill="#fbf4e4" stroke="#b9a78e" strokeWidth="0.06" />}
      {g.panels.map((p, i) => (
        <motion.rect key={`${r.panel_count}-${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(0.5, i * 0.012) }}
          x={p.x - g.across_m / 2} y={p.y - deep / 2} width={g.across_m} height={deep} rx="0.06" fill="#1f3a30" stroke="#F59E0B" strokeWidth="0.045" />
      ))}
    </svg>
  )
}

function Planner() {
  const [length, setLength] = useState(12)
  const [width, setWidth] = useState(9)
  const [day, setDay] = useState(14)
  const room = stairRoom(length, width)
  const plan = useQuery({
    queryKey: ['demo-plan', length, width],
    queryFn: () => api<LayoutResult>('/solar/optimise', 'POST', { ...PLACE, roof_length_m: length, roof_width_m: width, obstructions: room ? [room] : [] }),
    placeholderData: (p) => p,
  })
  const r = plan.data
  const flow = useQuery({
    queryKey: ['demo-flow', r?.capacity_kw, day],
    enabled: !!r,
    queryFn: () => api<FlowResult>('/energy/simulate', 'POST', { ...PLACE, day: '2026-03-21', capacity_kw: r!.capacity_kw, daily_consumption_kwh: day, battery_kwh: 5 }),
    placeholderData: (p) => p,
  })
  const money = useQuery({
    queryKey: ['demo-money', r?.capacity_kw, r?.annual_kwh],
    enabled: !!r && r.capacity_kw > 0,
    queryFn: () => api<FinanceResult>('/finance/analyse', 'POST', { capacity_kw: r!.capacity_kw, annual_generation_kwh: r!.annual_kwh, cost_per_kw: 55000, tariff_per_kwh: 7, export_credit_per_kwh: 2.5, self_consumption_pct: 50 }),
    placeholderData: (p) => p,
  })
  const hours = useMemo(() => (flow.data?.hours ?? []).map((h) => ({ hour: clock(h.hour), solar: h.solar, load: h.load })), [flow.data])

  return (
    <>
      <Wrap id="planner" className="bg-white">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <Lead title="See your roof as a power plant">
              Set the size of your terrace. The planner spaces the rows, keeps clear of the stair room and works out what the panels could make in a year.
            </Lead>
            <div className="mt-8 max-w-md space-y-5">
              <Slider label="Terrace length" unit=" m" min={4} max={25} step={0.5} value={length} onChange={setLength} />
              <Slider label="Terrace width" unit=" m" min={4} max={18} step={0.5} value={width} onChange={setWidth} />
            </div>
            {r && (
              <div className="mt-8 grid grid-cols-3 gap-4" aria-live="polite">
                <Stat label="Panels" value={r.panel_count} />
                <Stat label="Capacity" value={r.capacity_kw} digits={1} unit="kW" />
                <Stat label="Each year" value={r.annual_kwh} unit="kWh" />
              </div>
            )}
            <p className="mt-5 text-sm text-muted">Example for a south-facing terrace in Ahmedabad with 550 W panels. Simulated, not a survey.</p>
            <LinkButton className="mt-6" to="/register">Open the 3D twin for your home</LinkButton>
          </div>
          <div className="grid place-items-center rounded-3xl bg-mint p-6">
            {plan.error ? <Problem error={plan.error} retry={plan.refetch} /> : r && <RoofPlan length={length} width={width} r={r} />}
          </div>
        </div>
      </Wrap>

      <Wrap className="bg-apricot/60">
        <div className="grid items-center gap-12 lg:grid-cols-[1.2fr_1fr]">
          <div className="order-2 rounded-3xl bg-white p-5 sm:p-7 lg:order-1">
            {flow.error ? <Problem error={flow.error} /> : (
              <Chart title="A day in March" unit="kW" note="Simulated" data={hours} x="hour"
                series={[{ key: 'solar', label: 'Solar', color: SERIES.solar, kind: 'area' }, { key: 'load', label: 'Home use', color: SERIES.home, kind: 'line' }]} />
            )}
          </div>
          <div className="order-1 lg:order-2">
            <Lead title="Know when to run the washing machine">
              Track appliances, daily use, battery and grid units in one place. Then move the heavy loads to the hours when your roof is doing the work.
            </Lead>
            <div className="mt-7 max-w-sm"><Slider label="Your home uses" unit=" kWh a day" min={4} max={50} value={day} onChange={setDay} /></div>
            {flow.data && <p className="mt-5 text-lg" aria-live="polite">With a 5 kWh battery, this home would meet <strong className="figure-num text-forest">{num(flow.data.self_sufficiency_pct)}%</strong> of its own needs on that day.</p>}
          </div>
        </div>
      </Wrap>

      <Wrap className="bg-forest text-paper">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div className="max-w-xl">
            <h2 className="text-3xl leading-tight sm:text-4xl">Work out the money before you spend it</h2>
            <p className="mt-4 text-lg leading-relaxed text-paper/85">Enter your quote, tariff and subsidy. You see the payback year, the running total and every assumption behind them.</p>
            <LinkButton variant="sun" className="mt-7" to="/register">Try it with your own quote</LinkButton>
          </div>
          {money.data && (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-7 self-center" aria-live="polite">
              {([['Cost before subsidy', rupees(money.data.gross_cost)], ['Saved in year one', rupees(money.data.first_year_saving)],
                ['Pays for itself in', money.data.payback_years ? `${money.data.payback_years} years` : 'Not within 25 years'], ['Saved over 25 years', rupees(money.data.lifetime_saving)]] as const).map(([k, v]) => (
                <div key={k} className="border-t border-paper/30 pt-3"><dt className="text-paper/80">{k}</dt><dd className="figure-num mt-1 text-2xl font-bold text-glow">{v}</dd></div>
              ))}
              <p className="col-span-2 text-sm text-paper/75">Example for the roof you set above: ₹55,000 per kW, ₹7 tariff, ₹2.50 export credit, half used at home. Not a quotation.</p>
            </dl>
          )}
        </div>
      </Wrap>
    </>
  )
}

const WEIGHTS = [['Units exported to the grid', 66.7], ['Units imported from the grid', 7.5], ['Import and export balance', 3.0], ['Age of the generation meter', 2.5], ['Sanctioned load', 2.5]] as const

export default function Home() {
  return (
    <>
      <Hero />
      <Wrap>
        <Lead title="How SuryaMitra works">Four steps, in this order. You can stop after the first and still get a useful answer.</Lead>
        <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t-3 border-sun pt-5">
              <h3 className="text-xl"><span className="figure-num mr-2 text-amber-ink">{i + 1}</span>{title}</h3>
              <p className="mt-2 leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </Wrap>
      <Planner />
      <Wrap>
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <Lead title="A prediction built on real bills, not only sunshine">
              The generation model is a trained CatBoost model that reads 29 details from billing and meter records. It does not use weather, and we say so.
            </Lead>
            <p className="mt-6 max-w-xl leading-relaxed text-muted">
              In its historical validation it was off by <strong className="text-ink">11.9 kWh</strong> on average (WAPE 18.1%). Those figures describe past data and do not promise the accuracy of a new prediction.
            </p>
            <LinkButton variant="plain" className="mt-6" to="/app/prediction">Run a prediction</LinkButton>
          </div>
          <figure>
            <figcaption className="font-display font-bold">What the model relies on most <span className="font-sans text-sm font-normal text-muted">(share of importance, %)</span></figcaption>
            <ul className="mt-5 space-y-4">
              {WEIGHTS.map(([name, v]) => (
                <li key={name}>
                  <div className="flex justify-between"><span>{name}</span><span className="figure-num font-semibold">{v}</span></div>
                  <div className="mt-1.5 h-2.5 rounded-r-sm bg-leaf" style={{ width: `${(v / 66.7) * 100}%` }} />
                </li>
              ))}
            </ul>
          </figure>
        </div>
      </Wrap>
      <Wrap className="bg-mint">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <Lead title="Notice when your panels fall behind">
            Compare what you expected with what you got. Small gaps are normal. Larger ones come with a list of things to check, starting with dust and shade.
          </Lead>
          <div className="overflow-hidden rounded-2xl bg-white">
            <table className="w-full text-left">
              <caption className="px-5 pt-4 pb-2 text-left text-sm text-muted">Example readings. The current check is a demo comparison with rule-of-thumb limits, and it cannot prove a fault.</caption>
              <thead className="text-sm text-muted"><tr><th className="px-5 py-2 font-medium">Expected</th><th className="px-5 py-2 font-medium">Actual</th><th className="px-5 py-2 font-medium">Status</th></tr></thead>
              <tbody className="figure-num">
                {([[420, 405, 'Normal', 'mint'], [420, 340, 'Attention required', 'apricot'], [420, 260, 'Significant deviation', 'alert']] as const).map(([e, a, s, tone]) => (
                  <tr key={s} className="border-t border-line"><td className="px-5 py-3.5">{e} kWh</td><td className="px-5 py-3.5">{a} kWh</td><td className="px-5 py-3.5"><Tag tone={tone}>{s}</Tag></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Wrap>
      <Wrap>
        <Lead title="Solar knowledge">Short, plain explanations for the questions that come up before you call an installer.</Lead>
        <ul className="mt-10 grid gap-x-12 gap-y-2 md:grid-cols-2">
          {ARTICLES.map((a) => (
            <li key={a.id} className="border-t border-line py-5">
              <Link to={`/knowledge#${a.id}`} className="group block"><h3 className="text-lg group-hover:text-leaf">{a.title}</h3><p className="mt-1 text-muted">{a.summary}</p></Link>
            </li>
          ))}
        </ul>
        <p className="mt-6"><Link to="/features" className="font-semibold text-leaf underline underline-offset-4">See every feature</Link></p>
      </Wrap>
      <Wrap className="bg-white">
        <div className="grid gap-14 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl">Common questions</h2>
            <div className="mt-6 divide-y divide-line">
              {FAQ.map(([q, a]) => <details key={q} className="py-4"><summary className="font-semibold">{q}</summary><p className="mt-2 leading-relaxed text-muted">{a}</p></details>)}
            </div>
          </div>
          <div id="contact"><h2 className="mb-6 text-3xl">Contact us</h2><ContactForm /></div>
        </div>
      </Wrap>
    </>
  )
}

