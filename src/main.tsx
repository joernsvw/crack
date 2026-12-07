import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { pruneLiveImages } from './features/discover/liveImages'

// Safari auf dem iPhone zeigt den gedrueckten Zustand (:active) von Knoepfen nur, wenn die Seite auf Beruehrungen hoert.
document.addEventListener('touchstart', () => {}, { passive: true })
// Live-Bilder aus der Brave-Suche duerfen nicht dauerhaft liegen bleiben.
pruneLiveImages()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
