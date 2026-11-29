import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/vendor/mds/styles.css'
import '@/styles/vendor/mds/themes/noodle.css'
import '@/styles/app.css'

const App = window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')
  ? lazy(() => import('@/features/admin/AdminApp'))
  : lazy(() => import('@/features/restaurants/LunchMap').then(({ LunchMap }) => ({ default: LunchMap })))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p role="status">アプリを読み込んでいます…</p>}><App /></Suspense>
  </StrictMode>,
)
