import { MotionConfig } from 'framer-motion'
import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout, PublicLayout } from './components/layouts'
import { LinkButton, Loading, Problem } from './components/ui'
import { BuildingProvider, useUser } from './lib/session'

const Home = lazy(() => import('./pages/Home'))
const Info = lazy(() => import('./pages/Info'))
const Auth = lazy(() => import('./pages/Auth'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Buildings = lazy(() => import('./pages/Buildings'))
const Upload = lazy(() => import('./pages/Upload'))
const Studio = lazy(() => import('./pages/Studio'))
const Predict = lazy(() => import('./pages/Predict'))
const Weather = lazy(() => import('./pages/Weather'))
const Optimise = lazy(() => import('./pages/Optimise'))
const Household = lazy(() => import('./pages/Household'))
const Battery = lazy(() => import('./pages/Battery'))
const Health = lazy(() => import('./pages/Health'))
const Advice = lazy(() => import('./pages/Advice'))
const Finance = lazy(() => import('./pages/Finance'))
const Reports = lazy(() => import('./pages/Reports'))
const SettingsPage = lazy(() => import('./pages/Settings'))

function Private() {
  const { data, isPending, error, refetch } = useUser()
  const { pathname } = useLocation()
  if (isPending) return <div className="p-8"><Loading /></div>
  if (error) return <div className="mx-auto max-w-lg p-8"><Problem error={error} retry={refetch} /></div>
  if (!data) return <Navigate to="/login" replace state={{ from: pathname }} />
  return (
    <BuildingProvider>
      <AppLayout user={data} />
    </BuildingProvider>
  )
}

function ScrollReset() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-6 py-28 text-center">
      <h1 className="text-3xl">This page does not exist</h1>
      <p className="mt-3 text-muted">The link may be old or mistyped.</p>
      <LinkButton to="/" className="mt-6">Go to the home page</LinkButton>
    </div>
  )
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ScrollReset />
      <Suspense fallback={<div className="p-8"><Loading /></div>}>
        <Routes>
          <Route element={<PublicLayout><Outlet /></PublicLayout>}>
            <Route index element={<Home />} />
            {['about', 'how-it-works', 'features', 'knowledge', 'contact'].map((p) => (
              <Route key={p} path={p} element={<Info page={p} />} />
            ))}
            {['login', 'register', 'forgot-password', 'reset-password'].map((p) => (
              <Route key={p} path={p} element={<Auth key={p} mode={p} />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="/app" element={<Private />}>
            <Route index element={<Dashboard />} />
            <Route path="buildings" element={<Buildings />} />
            <Route path="upload" element={<Upload />} />
            <Route path="studio" element={<Studio />} />
            <Route path="prediction" element={<Predict />} />
            <Route path="weather" element={<Weather />} />
            <Route path="optimisation" element={<Optimise />} />
            <Route path="household" element={<Household />} />
            <Route path="battery-grid" element={<Battery />} />
            <Route path="health" element={<Health />} />
            <Route path="recommendations" element={<Advice />} />
            <Route path="finance" element={<Finance />} />
            <Route path="reports" element={<Reports />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </MotionConfig>
  )
}
