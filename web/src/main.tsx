import './styles/fonts.css';
import './styles/theme.css';
import './styles/icons.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = createRoot(document.getElementById('root')!);

if (import.meta.env.DEV && window.location.pathname === '/__catalogo') {
  // Só no `vite dev`: conferir as peças da base (ui/catalog.tsx).
  void import('./ui/catalog').then(({ Catalog }) => root.render(<Catalog />));
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
