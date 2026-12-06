import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// A mesma CSP que a API manda (server/src/http/security.ts; web/test/csp.test.ts confere que não se afastam),
// para `vite preview` mostrar qualquer pedido que ela recusaria.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // A CSP só aceita arquivos da própria casa: nada embutido como data:.
  build: { assetsInlineLimit: 0 },
  preview: { headers: { 'Content-Security-Policy': CSP } },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
