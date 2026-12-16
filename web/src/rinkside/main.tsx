import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles/fonts.css';
import '../shared/styles/harbor.css';
import './rinkside.css';
import { App } from './App';
import { showReferences } from '../shared/api/client';
import { registerOfflineCopy } from './offlineCopy';

// A server error's message ends with its reference, so the coach can quote it (ADR-010 d8, Batch 32b).
showReferences(true);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Keeps a copy of the page for the rink with no signal (public/rinkside/sw.js). Built site only: in development
// Vite serves the page and a cached copy would hide changes. A copy saved just now is announced on Today (offlineCopy.ts).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void registerOfflineCopy(navigator.serviceWorker, '/rinkside/sw.js', '/rinkside/'); });
}
