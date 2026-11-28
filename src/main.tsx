import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { LunchMap } from '@/features/restaurants/LunchMap'
import '@/styles/vendor/mds/styles.css'
import '@/styles/vendor/mds/themes/noodle.css'
import '@/styles/app.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LunchMap />
  </StrictMode>,
)
