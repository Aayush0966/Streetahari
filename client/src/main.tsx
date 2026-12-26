import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { inject } from '@vercel/analytics';
import { App } from './ui/App';
import { I18nProvider } from './i18n';
import '@fontsource/mukta/latin-400.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/latin-800.css';
import '@fontsource/mukta/devanagari-400.css';
import '@fontsource/mukta/devanagari-600.css';
import '@fontsource/mukta/devanagari-800.css';
import '@fontsource/eczar/latin-500.css';
import '@fontsource/eczar/latin-700.css';
import '@fontsource/eczar/devanagari-500.css';
import '@fontsource/eczar/devanagari-700.css';
import './ui/global.css';

// Vercel Web Analytics: page views only, no cookies. No-op off Vercel.
inject();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
