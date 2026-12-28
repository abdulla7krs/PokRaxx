import { createRoot } from 'react-dom/client';
import './app.css';
import { App } from './App';
const start = () => createRoot(document.getElementById('root')!).render(<App />);
if (window.pokraxx) start(); else if (import.meta.env.DEV) void import('./try').then(start);
