import { createHash } from 'node:crypto';

const segment = (marker: number, body: Buffer) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

/** Um JPEG só com os cabeçalhos que a casa lê. `tag` muda o conteúdo, e com ele o hash. */
export function jpeg({ width = 512, height = 512, tag = 0, extra = [] as number[] } = {}): Buffer {
  const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...extra.map((marker) => segment(marker, Buffer.from('dado'))),
    segment(0xc0, frame),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([tag, 0xff, 0xd9]),
  ]);
}

export function png({ width = 512, height = 512, extra = [] as string[] } = {}): Buffer {
  // A casa não confere o CRC: fica zerado.
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...extra.map((type) => chunk(type, Buffer.from('dado'))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const sha256 = (content: Buffer) => createHash('sha256').update(content).digest('hex');
