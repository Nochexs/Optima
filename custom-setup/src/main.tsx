import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Kurulum sihirbazında sağ tık menüsünü ve metin kopyalamayı engelle
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

document.addEventListener('copy', (e) => {
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    return;
  }
  e.preventDefault();
});

// Optima-Setup React kökünü başlat
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
