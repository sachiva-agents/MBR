import { ResortNameProvider } from "./components/ResortNameProvider";
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Clear legacy invoice drafts before login, even when storage is full.
try {
  localStorage.removeItem("restaurant-active-invoice");
  localStorage.removeItem("restaurant-saved-invoice");
} catch { /* Browser storage may be disabled. */ }

createRoot(document.getElementById('root')).render(
  <ResortNameProvider><App /></ResortNameProvider>
)
