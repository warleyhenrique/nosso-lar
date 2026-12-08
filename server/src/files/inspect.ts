export interface Image {
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  /** EXIF, XMP, IPTC ou texto: onde se escondem lugar e hora da foto. */
  hasMetadata: boolean;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function jpeg(data: Buffer): Image | null {
  let hasMetadata = false;
  let size: { width: number; height: number } | null = null;
  let at = 2;
  while (at + 4 <= data.length) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Marcadores sem corpo.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    // Daqui em diante é a imagem em si.
    if (marker === 0xda) return size && { mime: 'image/jpeg', ...size, hasMetadata };
    const length = data.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > data.length) return null;
    // APP1 (EXIF, XMP), APP13 (IPTC) e comentário. O APP2 (perfil de cor) pode.
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) hasMetadata = true;
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      if (length < 7) return null;
      size = { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  return null;
}

function png(data: Buffer): Image | null {
  let hasMetadata = false;
  let size: { width: number; height: number } | null = null;
  let at = PNG.length;
  while (at + 12 <= data.length) {
    const length = data.readUInt32BE(at);
    const type = data.toString('latin1', at + 4, at + 8);
    if (at + 12 + length > data.length) return null;
    if (!size) {
      if (type !== 'IHDR' || length !== 13) return null;
      size = { width: data.readUInt32BE(at + 8), height: data.readUInt32BE(at + 12) };
    }
    if (['eXIf', 'tEXt', 'zTXt', 'iTXt'].includes(type)) hasMetadata = true;
    if (type === 'IEND') return { mime: 'image/png', ...size, hasMetadata };
    at += 12 + length;
  }
  return null;
}

/** O que a casa guarda: foto ou PDF, que não tem largura nem altura. */
export type Inspected = Image | { mime: 'application/pdf'; width: null; height: null; hasMetadata: false };

/** O tipo e o tamanho pelo conteúdo, lendo só os cabeçalhos. Nulo: não é JPG, PNG nem PDF. */
export function inspect(data: Buffer): Inspected | null {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { mime: 'application/pdf', width: null, height: null, hasMetadata: false };
  }
  const found =
    data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
      ? jpeg(data)
      : data.subarray(0, PNG.length).equals(PNG)
        ? png(data)
        : null;
  return found && found.width > 0 && found.height > 0 ? found : null;
}
