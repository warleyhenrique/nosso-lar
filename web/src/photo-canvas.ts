// A parte da foto que precisa de um navegador de verdade. Separada para os testes trocarem.
import type { Crop } from './photo';

/** Abre a imagem já virada como o EXIF manda. Falha se não for imagem. */
export const decode = (file: File): Promise<ImageBitmap> =>
  createImageBitmap(file, { imageOrientation: 'from-image' });

export interface Photo {
  /** JPEG novo, sem os metadados do original. */
  blob: Blob;
  /** Para mostrar antes de salvar: a CSP aceita `data:`, não `blob:`. */
  preview: string;
}

export async function draw(image: ImageBitmap, { x, y, side, size }: Crop): Promise<Photo> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  // PNG com transparência: o JPEG não tem, e sairia preto.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, x, y, side, side, 0, 0, size, size);
  const blob = await jpeg(canvas);
  return { blob, preview: canvas.toDataURL('image/jpeg', 0.85) };
}

const jpeg = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((made) => (made ? resolve(made) : reject(new Error('sem imagem'))), 'image/jpeg', 0.85),
  );

/** A foto de um documento, menor e sem os metadados do original. */
export function shrink(image: ImageBitmap, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  return jpeg(canvas);
}
