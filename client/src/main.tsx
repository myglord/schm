import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/index.css'

// NOTE: React.StrictMode is intentionally omitted. Its dev-only double-invoke of
// effects leaves @react-three/fiber v8 canvases dead (the 3D digital twin renders
// blank). Everything else is StrictMode-safe; drop it back in if R3F is upgraded.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
)
