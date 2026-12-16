import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles/fonts.css';
import '../shared/styles/harbor.css';
import './coach.css';
import { App } from './App';
import { showReferences } from '../shared/api/client';

// A server error's message ends with its reference, so the coach can quote it (ADR-010 d8, Batch 32b).
showReferences(true);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
