import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource/tektur/600.css';
import '@fontsource/tektur/700.css';
import './styles.css';
import App from './App';
import { rememberKey } from './api';

rememberKey();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Only for notifications (see public/sw.js). Needs HTTPS, so it's skipped on plain Wi-Fi.
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
