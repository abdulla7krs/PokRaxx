import './utils/silence-console-log';
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-500.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
import './index.css';
import './i18n';
import App from './App';
import { installAuthInterceptors } from './auth';
import GuestApp from './components/GuestApp';
import { LANG, RTL, Lserver } from './L';
import axios from 'axios';
const IS_GUEST = !!(window as any).__EZ_GUEST__;

// Attach the session token to all API requests and handle 401s globally.
if (!IS_GUEST) installAuthInterceptors();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Failed to find the root element');

// the server's own error texts are English
if (RTL) axios.interceptors.response.use(undefined, e => { const d = e?.response?.data; if (d && typeof d.error === 'string') d.error = Lserver(d.error); return Promise.reject(e); });

// Arabic: the whole page runs right to left
document.documentElement.lang = LANG; document.documentElement.dir = RTL ? 'rtl' : 'ltr';

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    {IS_GUEST ? <GuestApp /> : <App />}
  </React.StrictMode>
);

if (!IS_GUEST && 'serviceWorker' in navigator && window.isSecureContext) { window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); }); }
