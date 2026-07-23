import { useEffect, lazy, Suspense } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { useSmoothScroll } from '@/lib/useSmoothScroll'
import Landing from '@/pages/Landing'
import Placeholder from '@/pages/Placeholder'
import Login from '@/pages/auth/Login'
import Register from '@/pages/auth/Register'
import Forgot from '@/pages/auth/Forgot'
import Shell, { Protected } from '@/components/dash/Shell'
import Overview from '@/pages/app/Overview'
import Animals from '@/pages/app/Animals'
import AnimalDetail from '@/pages/app/AnimalDetail'
import Alerts from '@/pages/app/Alerts'
import VitalWave from '@/components/viz/VitalWave'

// Three.js is heavy — only pull it in on the twin route.
const Twin = lazy(() => import('@/pages/app/Twin'))

function TwinFallback() {
  return (
    <div className="grid min-h-[60vh] place-items-center rounded-3xl border border-line">
      <div className="w-56 text-center">
        <VitalWave tone="signal" intensity={0.3} height={60} />
        <p className="mt-2 font-mono text-[11px] text-muted">Rendering the farm…</p>
      </div>
    </div>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  useSmoothScroll()
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />

        {/* auth */}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot" element={<Forgot />} />

        {/* console */}
        <Route
          path="/dashboard"
          element={
            <Protected>
              <Shell />
            </Protected>
          }
        >
          <Route index element={<Overview />} />
          <Route path="animals" element={<Animals />} />
          <Route path="animals/:id" element={<AnimalDetail />} />
          <Route path="alerts" element={<Alerts />} />
          <Route
            path="twin"
            element={
              <Suspense fallback={<TwinFallback />}>
                <Twin />
              </Suspense>
            }
          />
          <Route
            path="ai"
            element={<SoonPanel title="AI Lab" blurb="LSTM & Isolation-Forest explainability, SHAP, ROC and the confusion matrix land here next." />}
          />
          <Route
            path="reports"
            element={<SoonPanel title="Reports" blurb="Weekly, monthly, health, disease and economic reports — exportable to PDF, CSV and Excel." />}
          />
          <Route
            path="billing"
            element={<SoonPanel title="Billing" blurb="Invoices, subscription status and the upgrade workflow in ₹ with UPI/Razorpay." />}
          />
          <Route
            path="settings"
            element={<SoonPanel title="Settings" blurb="Profile, farm, sensor configuration, notifications, security and API keys." />}
          />
        </Route>

        {/* marketing app links still being built */}
        <Route
          path="/demo"
          element={
            <Placeholder
              title="Request a demo"
              blurb="We'll model your barn and replay the alert you'd have received last season."
              tone="vital"
            />
          }
        />
        <Route
          path="/pricing"
          element={
            <Placeholder
              title="Plans & feature comparison"
              blurb="The full comparison table and upgrade workflow live here."
              tone="vital"
            />
          }
        />
        <Route
          path="/checkout"
          element={
            <Placeholder
              title="Secure checkout"
              blurb="UPI, Razorpay, cards and net-banking for Indian farms — being connected."
              tone="vital"
            />
          }
        />
        <Route
          path="*"
          element={
            <Placeholder
              title="Off the grid"
              blurb="This page isn't part of the herd network. Let's get you back."
              tone="alert"
            />
          }
        />
      </Routes>
    </>
  )
}

function SoonPanel({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="glass grid min-h-[60vh] place-items-center rounded-3xl p-10 text-center">
      <div className="max-w-md">
        <p className="eyebrow mb-3">Console module</p>
        <h1 className="font-display text-3xl font-semibold text-bone">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{blurb}</p>
        <span className="mt-6 inline-block rounded-full border border-line px-3 py-1.5 font-mono text-[10px] uppercase tracking-wide text-muted">
          In build
        </span>
      </div>
    </div>
  )
}
