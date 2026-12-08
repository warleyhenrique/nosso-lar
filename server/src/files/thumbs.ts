import { execFile } from 'node:child_process';
import sharp from 'sharp';

/** A miniatura em JPG, ou nulo se o arquivo não se deixa desenhar. Trocada nos testes. */
export type Thumbnailer = (content: Buffer, mime: string) => Promise<Buffer | null>;

const SIDE = 400;
const MAX_PIXELS = 60_000_000;

// A casa não guarda nada em cache do sharp: são documentos.
sharp.cache(false);

const shrink = (content: Buffer) =>
  sharp(content, { limitInputPixels: MAX_PIXELS })
    // Endireita pela orientação da foto; a saída não leva metadado nenhum.
    .rotate()
    .resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 75 })
    .toBuffer();

/** A primeira página do PDF, pela entrada e saída padrão: nada é escrito em disco. */
const firstPage = (content: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      'pdftoppm',
      ['-f', '1', '-l', '1', '-singlefile', '-scale-to', String(SIDE), '-jpeg', '-'],
      { encoding: 'buffer', timeout: 15_000, killSignal: 'SIGKILL', maxBuffer: 20 * 1024 * 1024 },
      (error, stdout) => (error || !stdout.length ? reject(error ?? new Error('sem saída')) : resolve(stdout)),
    );
    // Quem falha primeiro é o processo; o aviso de cano fechado não interessa.
    child.stdin!.on('error', () => {});
    child.stdin!.end(content);
  });

export const makeThumbnail: Thumbnailer = async (content, mime) => {
  try {
    return await shrink(mime === 'application/pdf' ? await firstPage(content) : content);
  } catch {
    return null;
  }
};
