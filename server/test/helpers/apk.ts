// Um APK mínimo, assinado com a chave só de teste de `test/fixtures`. O apksigner de verdade é
// conferido no CI, contra o APK do app (job "APK no servidor").
import { createHash, createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const certificate = new X509Certificate(fixture('test-signer.crt'));
const key = createPrivateKey(fixture('test-signer.key'));

export const TEST_CERT_SHA256 = createHash('sha256').update(certificate.raw).digest('hex');

const u16 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 2);
  values.forEach((value, i) => out.writeUInt16LE(value, i * 2));
  return out;
};
const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
  return out;
};
const u64 = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(BigInt(value));
  return out;
};
const prefixed = (...parts: Buffer[]) => {
  const content = Buffer.concat(parts);
  return Buffer.concat([u32(content.length), content]);
};

const chunk = (type: number, header: number, ...body: Buffer[]) => {
  const content = Buffer.concat(body);
  return Buffer.concat([u16(type, header), u32(8 + content.length), content]);
};

function manifest(packageName: string, versionCode: number, versionName: string, utf8: boolean): Buffer {
  const strings = ['versionCode', 'versionName', 'package', 'manifest', packageName, versionName];
  const encoded = strings.map((text) =>
    utf8
      ? Buffer.concat([Buffer.from([text.length, Buffer.byteLength(text)]), Buffer.from(text), Buffer.from([0])])
      : Buffer.concat([u16(text.length), Buffer.from(text, 'utf16le'), u16(0)]),
  );
  let offset = 0;
  const offsets = encoded.map((item) => {
    const at = offset;
    offset += item.length;
    return at;
  });
  const data = Buffer.concat(encoded);
  const pool = chunk(
    0x0001,
    28,
    u32(strings.length, 0, utf8 ? 0x100 : 0, 28 + strings.length * 4, 0),
    u32(...offsets),
    data,
    Buffer.alloc((4 - (data.length % 4)) % 4),
  );
  const ids = chunk(0x0180, 8, u32(0x0101021b, 0x0101021c));
  const attribute = (name: number, type: number, value: number) =>
    Buffer.concat([u32(0xffffffff, name, 0xffffffff), u16(8), Buffer.from([0, type]), u32(value)]);
  const element = chunk(
    0x0102,
    16,
    u32(1, 0xffffffff, 0xffffffff, 3),
    u16(20, 20, 3, 0, 0, 0),
    attribute(0, 0x10, versionCode),
    attribute(1, 0x03, 5),
    attribute(2, 0x03, 4),
  );
  return chunk(0x0003, 8, pool, ids, element);
}

function zip(name: string, content: Buffer) {
  const packed = deflateRawSync(content);
  const file = Buffer.from(name);
  const local = Buffer.concat([
    u32(0x04034b50),
    u16(20, 0, 8, 0, 0),
    u32(0, packed.length, content.length),
    u16(file.length, 0),
    file,
    packed,
  ]);
  const central = Buffer.concat([
    u32(0x02014b50),
    u16(20, 20, 0, 8, 0, 0),
    u32(0, packed.length, content.length),
    u16(file.length, 0, 0, 0, 0),
    u32(0, 0),
    file,
  ]);
  const end = Buffer.concat([u32(0x06054b50), u16(0, 0, 1, 1), u32(central.length, local.length), u16(0)]);
  return { local, central, end };
}

const digest = (sections: Buffer[]) => {
  const chunks = sections.map((section) => {
    const head = Buffer.concat([Buffer.from([0xa5]), u32(section.length)]);
    return createHash('sha256').update(head).update(section).digest();
  });
  const head = Buffer.concat([Buffer.from([0x5a]), u32(chunks.length)]);
  return createHash('sha256').update(head).update(Buffer.concat(chunks)).digest();
};

export function buildApk({
  packageName = 'br.app.quintaldigital.nossolar',
  versionCode = 200,
  versionName = '0.14.0-teste',
  scheme = 3 as 2 | 3,
  utf8 = false,
  /** Um par a mais no bloco de assinatura, com este id. */
  extraBlock = 0,
} = {}): Buffer {
  const { local, central, end } = zip('AndroidManifest.xml', manifest(packageName, versionCode, versionName, utf8));
  const algorithm = u32(0x0103); // RSA PKCS#1 com SHA-256
  const sdks = scheme === 3 ? u32(34, 0x7fffffff) : Buffer.alloc(0);
  const signedData = Buffer.concat([
    prefixed(prefixed(algorithm, prefixed(digest([local, central, end])))),
    prefixed(prefixed(certificate.raw)),
    sdks,
    prefixed(),
  ]);
  const signer = prefixed(
    prefixed(signedData),
    sdks,
    prefixed(prefixed(algorithm, prefixed(sign('sha256', signedData, key)))),
    prefixed(certificate.publicKey.export({ type: 'spki', format: 'der' }) as Buffer),
  );
  const value = prefixed(signer);
  const pair = Buffer.concat([u64(4 + value.length), u32(scheme === 3 ? 0xf05368c0 : 0x7109871a), value]);
  const extra = extraBlock ? Buffer.concat([u64(4), u32(extraBlock)]) : Buffer.alloc(0);
  const size = pair.length + extra.length + 24;
  const block = Buffer.concat([u64(size), pair, extra, u64(size), Buffer.from('APK Sig Block 42')]);
  const last = Buffer.from(end);
  last.writeUInt32LE(local.length + block.length, 16);
  return Buffer.concat([local, block, central, last]);
}
