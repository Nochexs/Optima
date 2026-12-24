import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Masaüstü deneyimi için varsayılan sağ tık menüsünü ve tarayıcı arama/kısayollarını engelle
// Metin seçimi ve kopyalama CSS (user-select: none / input, textarea, .select-text) üzerinden yönetilir
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

document.addEventListener(
  'keydown',
  (e) => {
    const key = e.key.toLowerCase();
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;

    // WebView2 "Sayfada Bul" (F3, Ctrl+F, Ctrl+G), yazdırma (Ctrl+P) ve caret browsing (F7)
    if (
      e.key === 'F3' ||
      e.key === 'F7' ||
      (isCtrlOrCmd && (key === 'f' || key === 'g' || key === 'p'))
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);

// React kökünü DOM'a bağla
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
