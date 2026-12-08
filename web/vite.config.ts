import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/**
 * O que o pdf.js busca pelo nome enquanto desenha (web/src/file-pages.ts): os decodificadores de imagem
 * de PDF escaneado, em JavaScript, e as fontes-padrão. Tudo sai da própria casa.
 */
function pdfjsFiles(): Plugin {
  const root = new URL('./node_modules/pdfjs-dist/', import.meta.url);
  const folders = {
    wasm: (name: string) => /_nowasm_fallback\.js$|^LICENSE_(PDFJS_)?(JBIG2|OPENJPEG)$/.test(name),
    standard_fonts: () => true,
  };
  return {
    name: 'pdfjs-files',
    apply: 'build',
    generateBundle() {
      for (const [folder, wanted] of Object.entries(folders)) {
        for (const name of readdirSync(new URL(`${folder}/`, root)).filter(wanted)) {
          const source = readFileSync(new URL(`${folder}/${name}`, root));
          this.emitFile({ type: 'asset', fileName: `pdfjs/${folder}/${name}`, source });
        }
      }
    },
  };
}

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
  plugins: [react(), tailwindcss(), pdfjsFiles()],
  // A CSP só aceita arquivos da própria casa: nada embutido como data:.
  build: { assetsInlineLimit: 0 },
  preview: { headers: { 'Content-Security-Policy': CSP } },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
