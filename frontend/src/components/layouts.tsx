import { useQueryClient } from '@tanstack/react-query'
import {
  BatteryCharging, Box, Building2, CloudSun, FileText, Gauge, HeartPulse, ImageUp, IndianRupee, LayoutGrid, Lightbulb, LogOut, Menu, Plug, Settings, Sparkles, X,
} from 'lucide-react'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useBuildings, useUser } from '../lib/session'
import type { User } from '../lib/types'
import { cx, inputClass, LinkButton, Loading } from './ui'

function Logo({ light }: { light?: boolean }) {
  return (
    <Link to="/" className={cx('flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight', light ? 'text-paper' : 'text-forest')}>
      <img src="/favicon.svg" alt="" width={34} height={34} />
      SURYAMITRA AI
    </Link>
  )
}

const PUBLIC = [
  ['/how-it-works', 'How it works'],
  ['/features', 'Features'],
  ['/knowledge', 'Solar knowledge'],
  ['/about', 'About'],
  ['/contact', 'Contact'],
] as const

export function PublicLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { data: user } = useUser()
  useEffect(() => setOpen(false), [pathname])
  const links = PUBLIC.map(([to, label]) => (
    <NavLink key={to} to={to} className={({ isActive }) => cx('rounded-lg px-3 py-2 font-medium hover:text-leaf', isActive && 'text-leaf')}>
      {label}
    </NavLink>
  ))
  const enter = user ? (
    <LinkButton small to="/app">Open dashboard</LinkButton>
  ) : (
    <>
      <LinkButton small variant="ghost" to="/login">Sign in</LinkButton>
      <LinkButton small to="/register">Get started</LinkButton>
    </>
  )
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <header className="sticky top-0 z-40 border-b border-line/70 bg-paper/92 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5">
          <Logo />
          <nav aria-label="Main" className="hidden items-center text-[0.95rem] lg:flex">{links}</nav>
          <div className="hidden items-center gap-2 lg:flex">{enter}</div>
          <button type="button" className="rounded-lg p-2 lg:hidden" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
        {open && (
          <nav aria-label="Main" className="flex flex-col gap-1 border-t border-line px-5 py-4 lg:hidden">
            {links}
            <div className="mt-3 flex gap-2">{enter}</div>
          </nav>
        )}
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="bg-forest text-paper">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <Logo light />
            <p className="mt-4 max-w-sm text-paper/85">Making Every Indian Rooftop Smarter, Greener and More Powerful.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-col gap-2.5">
            {PUBLIC.map(([to, label]) => <Link key={to} to={to} className="text-paper/85 hover:text-glow">{label}</Link>)}
          </nav>
          <p className="text-sm leading-relaxed text-paper/75">
            Simulated and example figures are labelled as such. They are not a site survey, a quotation or financial advice.
          </p>
        </div>
      </footer>
    </div>
  )
}

const NAV = [
  ['', [['/app', 'Dashboard', LayoutGrid]]],
  ['Your home', [
    ['/app/buildings', 'My buildings', Building2],
    ['/app/upload', 'Upload photos', ImageUp],
    ['/app/studio', '3D solar twin', Box],
  ]],
  ['Plan', [
    ['/app/optimisation', 'Panel optimisation', Gauge],
    ['/app/weather', 'Weather and sun', CloudSun],
    ['/app/prediction', 'Generation prediction', Sparkles],
    ['/app/finance', 'Financial analysis', IndianRupee],
  ]],
  ['Track', [
    ['/app/household', 'Household energy', Plug],
    ['/app/battery-grid', 'Battery and grid', BatteryCharging],
    ['/app/health', 'Solar health', HeartPulse],
    ['/app/recommendations', 'Recommendations', Lightbulb],
    ['/app/reports', 'Reports', FileText],
  ]],
] as const

export function AppLayout({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { buildings, building, select } = useBuildings()
  const qc = useQueryClient()
  const go = useNavigate()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [])

  const signOut = async () => {
    await api('/auth/logout', 'POST')
    go('/')
    qc.clear()
  }
  const item = 'flex items-center gap-3 rounded-lg px-3 py-2 text-[0.94rem] font-medium transition-colors'
  const sidebar = (
    <div className="flex h-full flex-col overflow-y-auto bg-forest px-4 py-5 text-paper">
      <div className="mb-6 px-2"><Logo light /></div>
      <nav aria-label="Dashboard" className="flex-1 space-y-5">
        {NAV.map(([group, items]) => (
          <div key={group}>
            {group && <p className="mb-1.5 px-3 text-sm text-paper/65">{group}</p>}
            {items.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => cx(item, isActive ? 'bg-paper text-forest' : 'text-paper/90 hover:bg-white/10')}>
                <Icon size={18} aria-hidden /> {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="mt-6 border-t border-white/15 pt-4">
        <NavLink to="/app/settings" className={({ isActive }) => cx(item, isActive ? 'bg-paper text-forest' : 'text-paper/90 hover:bg-white/10')}>
          <Settings size={18} aria-hidden /> Settings
        </NavLink>
        <button type="button" onClick={signOut} className={cx(item, 'w-full text-paper/90 hover:bg-white/10')}>
          <LogOut size={18} aria-hidden /> Sign out
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-ink/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">{sidebar}</aside>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line/70 bg-paper/92 px-4 backdrop-blur sm:px-8">
        <button type="button" aria-label="Open menu" aria-expanded={open} className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)}><Menu /></button>
        {building ? (
          <label className="flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="hidden sm:inline">Building</span>
            <select aria-label="Building" className={cx(inputClass, 'min-h-9! max-w-56')} value={building.id} onChange={(e) => select(Number(e.target.value))}>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : <span />}
        <Link to="/app/settings" className="flex items-center gap-2.5 text-sm font-medium">
          <span className="hidden sm:inline">{user.full_name}</span>
          <span aria-hidden className="grid size-9 place-items-center rounded-full bg-sun font-display font-bold text-ink">{user.full_name[0]?.toUpperCase()}</span>
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-[90rem] px-4 py-7 sm:px-8">
        <Suspense fallback={<Loading />}><Outlet /></Suspense>
      </main>
    </div>
  )
}
