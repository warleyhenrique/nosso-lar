// O que se aceita guardar num documento (docs/modulos/documentos.md). As mesmas regras do app.
import { decode, shrink } from './photo-canvas';

export const MAX_FILE = 20 * 1024 * 1024;
/** Lado maior de uma foto de documento (docs/05-sync.md). */
export const MAX_PHOTO_SIDE = 2560;
export const ACCEPT = 'application/pdf,image/jpeg,image/png';
export const NOT_ACCEPTED = 'Só dá para guardar PDF, JPG ou PNG.';

const MB = 1024 * 1024;

// Para cima: "20 MB. O limite é 20 MB" não diria nada.
export const tooBig = (size: number): string =>
  `O arquivo tem ${Math.ceil(size / MB)} MB. O limite é 20 MB: tente uma foto ou um PDF menor.`;

/** De 1 a 120 caracteres, sem espaço nas pontas, como a casa pede. */
export const cleanName = (name: string, fallback = 'Arquivo'): string => name.trim().slice(0, 120).trim() || fallback;

export const sizeText = (size: number): string =>
  size < MB
    ? `${Math.max(1, Math.floor(size / 1024))} KB`
    : `${(size / MB).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;

/** "PDF · 1,2 MB". */
export const fileLabel = (mime: string, size: number): string =>
  `${mime === 'application/pdf' ? 'PDF' : mime.startsWith('image/') ? 'Foto' : 'Arquivo'} · ${sizeText(size)}`;

export function fitWithin(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** O tipo e o nome para baixar saem do conteúdo: a versão anterior ou um arquivo trocado pode ser de outro. */
export function downloadAs(name: string, bytes: ArrayBuffer): { name: string; type: string } {
  const head = new Uint8Array(bytes.slice(0, 4)).join(',');
  const [extension, type] =
    head === '37,80,68,70'
      ? ['pdf', 'application/pdf']
      : head === '137,80,78,71'
        ? ['png', 'image/png']
        : ['jpg', 'image/jpeg'];
  return { name: `${name.replace(/\.(pdf|jpe?g|png)$/i, '')}.${extension}`, type };
}

export type Prepared = { blob: Blob; name: string; problem?: undefined } | { problem: string };

/** O PDF vai como está; a foto é reduzida e refeita, sem os metadados (onde fica a localização). */
export async function prepareFile(file: File): Promise<Prepared> {
  const name = cleanName(file.name);
  if (file.type === 'application/pdf') {
    return file.size > MAX_FILE ? { problem: tooBig(file.size) } : { blob: file, name };
  }
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return { problem: NOT_ACCEPTED };
  try {
    const image = await decode(file);
    const size = fitWithin(image.width, image.height, MAX_PHOTO_SIDE);
    const blob = await shrink(image, size.width, size.height);
    return blob.size > MAX_FILE ? { problem: tooBig(blob.size) } : { blob, name };
  } catch {
    return { problem: NOT_ACCEPTED };
  }
}
