/// <reference types="vite/client" />
// Desenha um arquivo em telas (`canvas`). Precisa de um navegador de verdade: separado para os testes trocarem.
// O PDF é desenhado pelo pdf.js, da própria casa: nada de visualizador de fora e a CSP não muda.

export interface Pages {
  count: number;
  /** `turns`: quartos de volta. Cada desenho pede um `canvas` novo. */
  draw(index: number, canvas: HTMLCanvasElement, turns: number): Promise<void>;
  close(): void;
}

/** Largura em que uma página de PDF é desenhada: dá para aproximar sem borrar. */
const PAGE_WIDTH = 1600;

const isPdf = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';

async function pdfPages(bytes: ArrayBuffer): Promise<Pages> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    // WebAssembly pediria afrouxar a CSP; há a mesma coisa em JavaScript.
    useWasm: false,
    wasmUrl: '/pdfjs/wasm/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
  });
  const document = await task.promise;
  return {
    count: document.numPages,
    draw: async (index, canvas, turns) => {
      const page = await document.getPage(index + 1);
      const rotation = (page.rotate + turns * 90) % 360;
      const scale = PAGE_WIDTH / page.getViewport({ scale: 1, rotation }).width;
      const viewport = page.getViewport({ scale, rotation });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
    },
    close: () => void task.destroy(),
  };
}

async function imagePages(bytes: ArrayBuffer): Promise<Pages> {
  const image = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
  return {
    count: 1,
    draw: async (_index, canvas, turns) => {
      const side = turns % 2 === 1;
      canvas.width = side ? image.height : image.width;
      canvas.height = side ? image.width : image.height;
      const context = canvas.getContext('2d')!;
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((turns * Math.PI) / 2);
      context.drawImage(image, -image.width / 2, -image.height / 2);
    },
    close: () => image.close(),
  };
}

export const openPages = (bytes: ArrayBuffer): Promise<Pages> => (isPdf(bytes) ? pdfPages(bytes) : imagePages(bytes));
