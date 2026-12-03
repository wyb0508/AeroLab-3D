import { createRoot } from 'react-dom/client'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700-italic.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import App from './App'
import './style.css'
import './analysis/analysis.css'
import './instruments.css'
createRoot(document.getElementById('root')!).render(<App />)
