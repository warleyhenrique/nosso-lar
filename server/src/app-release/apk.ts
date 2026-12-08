// Lê um APK e confere a assinatura v2 ou v3, só com o Node: a imagem da API não tem o apksigner.
// Formato: https://source.android.com/docs/security/features/apksigning/v2
import { constants, createHash, createPublicKey, verify, X509Certificate } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export class ApkError extends Error {}

export interface ApkInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
  /** SHA-256 do certificado de quem assinou, em hexadecimal. */
  certSha256: string;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const MAGIC = 'APK Sig Block 42';
const V3 = 0xf05368c0;
const V2 = 0x7109871a;
const V31 = 0x1b93ad61;
const CHUNK = 1024 * 1024;

type Hash = 'sha256' | 'sha512';
const PSS = (saltLength: number) => ({ padding: constants.RSA_PKCS1_PSS_PADDING, saltLength });
// Os algoritmos que o apksigner usa. Os de verity (0x042x) ficam de fora e são ignorados.
const ALGORITHMS = new Map<number, { hash: Hash; extra?: object }>([
  [0x0101, { hash: 'sha256', extra: PSS(32) }],
  [0x0102, { hash: 'sha512', extra: PSS(64) }],
  [0x0103, { hash: 'sha256' }],
  [0x0104, { hash: 'sha512' }],
  [0x0201, { hash: 'sha256' }],
  [0x0202, { hash: 'sha512' }],
]);

/** Um pedaço com o tamanho (uint32) na frente. Devolve o pedaço e o que sobrou. */
function prefixed(data: Buffer): [Buffer, Buffer] {
  const length = data.readUInt32LE(0);
  if (4 + length > data.length) throw new ApkError('O bloco de assinatura está cortado.');
  return [data.subarray(4, 4 + length), data.subarray(4 + length)];
}

function sequence(data: Buffer): Buffer[] {
  const items: Buffer[] = [];
  let rest = data;
  while (rest.length) {
    const [item, after] = prefixed(rest);
    items.push(item);
    rest = after;
  }
  return items;
}

interface Zip {
  eocd: number;
  directory: number;
  entries: number;
}

function openZip(apk: Buffer): Zip {
  for (let at = apk.length - 22; at >= 0 && at >= apk.length - 22 - 0xffff; at--) {
    if (apk.readUInt32LE(at) !== EOCD || at + 22 + apk.readUInt16LE(at + 20) !== apk.length) continue;
    const directory = apk.readUInt32LE(at + 16);
    if (directory + apk.readUInt32LE(at + 12) !== at) break;
    return { eocd: at, directory, entries: apk.readUInt16LE(at + 10) };
  }
  throw new ApkError('O arquivo não é um APK.');
}

function readEntry(apk: Buffer, zip: Zip, wanted: string): Buffer {
  let at = zip.directory;
  for (let index = 0; index < zip.entries; index++) {
    if (apk.readUInt32LE(at) !== CENTRAL) break;
    const nameLength = apk.readUInt16LE(at + 28);
    const name = apk.toString('utf8', at + 46, at + 46 + nameLength);
    if (name === wanted) {
      const method = apk.readUInt16LE(at + 10);
      const size = apk.readUInt32LE(at + 20);
      const local = apk.readUInt32LE(at + 42);
      const start = local + 30 + apk.readUInt16LE(local + 26) + apk.readUInt16LE(local + 28);
      const content = apk.subarray(start, start + size);
      if (method === 0) return content;
      if (method === 8) return inflateRawSync(content, { maxOutputLength: 8 * CHUNK });
      break;
    }
    at += 46 + nameLength + apk.readUInt16LE(at + 30) + apk.readUInt16LE(at + 32);
  }
  throw new ApkError(`O APK não tem ${wanted}.`);
}

/** O bloco de assinatura fica entre os arquivos e o índice do ZIP. */
function signingBlock(apk: Buffer, zip: Zip): { start: number; blocks: Map<number, Buffer> } {
  const footer = zip.directory - 24;
  if (footer < 8 || apk.toString('latin1', footer + 8, zip.directory) !== MAGIC) {
    throw new ApkError('O APK não tem a assinatura v2 ou v3.');
  }
  const size = Number(apk.readBigUInt64LE(footer));
  const start = zip.directory - size - 8;
  if (start < 0 || Number(apk.readBigUInt64LE(start)) !== size) {
    throw new ApkError('O bloco de assinatura está cortado.');
  }
  const blocks = new Map<number, Buffer>();
  let at = start + 8;
  while (at + 12 <= footer) {
    const length = Number(apk.readBigUInt64LE(at));
    if (length < 4 || at + 8 + length > footer) throw new ApkError('O bloco de assinatura está cortado.');
    const id = apk.readUInt32LE(at + 8);
    // Com um id repetido, a casa e o Android poderiam ler blocos diferentes.
    if (blocks.has(id)) throw new ApkError('O bloco de assinatura tem um id repetido.');
    blocks.set(id, apk.subarray(at + 12, at + 8 + length));
    at += 8 + length;
  }
  return { start, blocks };
}

/** O resumo do conteúdo, em pedaços de 1 MB: arquivos, índice e fim do ZIP. */
function contentDigest(apk: Buffer, zip: Zip, blockStart: number, hash: Hash): Buffer {
  const end = Buffer.from(apk.subarray(zip.eocd));
  // O fim do ZIP é resumido como se o bloco de assinatura não existisse.
  end.writeUInt32LE(blockStart, 16);
  const digests: Buffer[] = [];
  for (const section of [apk.subarray(0, blockStart), apk.subarray(zip.directory, zip.eocd), end]) {
    for (let at = 0; at < section.length; at += CHUNK) {
      const chunk = section.subarray(at, at + CHUNK);
      const head = Buffer.alloc(5, 0xa5);
      head.writeUInt32LE(chunk.length, 1);
      digests.push(createHash(hash).update(head).update(chunk).digest());
    }
  }
  const head = Buffer.alloc(5, 0x5a);
  head.writeUInt32LE(digests.length, 1);
  return createHash(hash).update(head).update(Buffer.concat(digests)).digest();
}

/** Confere a assinatura e o conteúdo, e devolve o SHA-256 do certificado. */
function verifySignature(apk: Buffer, zip: Zip): string {
  const { start, blocks } = signingBlock(apk, zip);
  // O Android lê o v3.1 antes do v3. A casa não troca de chave, então não o aceita.
  if (blocks.has(V31)) throw new ApkError('O APK tem troca de chave (v3.1), que a casa não aceita.');
  const v3 = blocks.get(V3);
  const value = v3 ?? blocks.get(V2);
  if (!value) throw new ApkError('O APK não tem a assinatura v2 ou v3.');

  const signers = sequence(prefixed(value)[0]);
  if (signers.length !== 1) throw new ApkError('O APK deve ter um assinante só.');
  const [signedData, afterData] = prefixed(signers[0]!);
  // No v3 vêm os SDKs mínimo e máximo antes das assinaturas.
  const [signatures, afterSignatures] = prefixed(v3 ? afterData.subarray(8) : afterData);
  const [publicKey] = prefixed(afterSignatures);

  const [digests, afterDigests] = prefixed(signedData);
  const [certificates] = prefixed(afterDigests);
  const certificate = new X509Certificate(sequence(certificates)[0]!);
  const key: KeyObject = createPublicKey({ key: publicKey, format: 'der', type: 'spki' });
  if (!key.equals(certificate.publicKey)) throw new ApkError('A chave não é a do certificado.');

  const expected = new Map(sequence(digests).map((item) => [item.readUInt32LE(0), prefixed(item.subarray(4))[0]]));
  let checked = 0;
  for (const item of sequence(signatures)) {
    const id = item.readUInt32LE(0);
    const algorithm = ALGORITHMS.get(id);
    if (!algorithm) continue;
    const [signature] = prefixed(item.subarray(4));
    if (!verify(algorithm.hash, signedData, { key, ...algorithm.extra }, signature)) {
      throw new ApkError('A assinatura não confere.');
    }
    if (!expected.get(id)?.equals(contentDigest(apk, zip, start, algorithm.hash))) {
      throw new ApkError('O conteúdo não é o que foi assinado.');
    }
    checked += 1;
  }
  if (!checked) throw new ApkError('O APK não tem uma assinatura que a casa saiba conferir.');
  return createHash('sha256').update(certificate.raw).digest('hex');
}

const VERSION_CODE = 0x0101021b;
const VERSION_NAME = 0x0101021c;
const TYPE_STRING = 0x03;
const TYPE_DECIMAL = 0x10;

/** Os textos do AndroidManifest binário, em UTF-8 ou UTF-16. */
function stringPool(chunk: Buffer): string[] {
  const count = chunk.readUInt32LE(8);
  const utf8 = (chunk.readUInt32LE(16) & 0x100) !== 0;
  const base = chunk.readUInt32LE(20);
  const header = chunk.readUInt16LE(2);
  return Array.from({ length: count }, (_, index) => {
    let at = base + chunk.readUInt32LE(header + index * 4);
    if (utf8) {
      // Dois tamanhos (em letras e em bytes), de um ou dois bytes cada.
      at += chunk[at]! & 0x80 ? 2 : 1;
      let length = chunk[at++]!;
      if (length & 0x80) length = ((length & 0x7f) << 8) | chunk[at++]!;
      return chunk.toString('utf8', at, at + length);
    }
    let length = chunk.readUInt16LE(at);
    at += 2;
    if (length & 0x8000) {
      length = ((length & 0x7fff) << 16) | chunk.readUInt16LE(at);
      at += 2;
    }
    return chunk.toString('utf16le', at, at + length * 2);
  });
}

/** Pacote e versão, do primeiro elemento do AndroidManifest (`<manifest>`). */
function readManifest(xml: Buffer): Omit<ApkInfo, 'certSha256'> {
  let strings: string[] = [];
  let ids: number[] = [];
  let at = xml.readUInt16LE(2);
  while (at + 8 <= xml.length) {
    const type = xml.readUInt16LE(at);
    const headerSize = xml.readUInt16LE(at + 2);
    const size = xml.readUInt32LE(at + 4);
    if (size < 8 || at + size > xml.length) break;
    const chunk = xml.subarray(at, at + size);
    if (type === 0x0001) strings = stringPool(chunk);
    else if (type === 0x0180) {
      ids = Array.from({ length: (size - headerSize) / 4 }, (_, i) => chunk.readUInt32LE(headerSize + i * 4));
    } else if (type === 0x0102) {
      let packageName: string | undefined;
      let versionCode: number | undefined;
      let versionName: string | undefined;
      const first = headerSize + chunk.readUInt16LE(headerSize + 8);
      const width = chunk.readUInt16LE(headerSize + 10);
      const count = chunk.readUInt16LE(headerSize + 12);
      for (let i = 0; i < count; i++) {
        const attribute = first + i * width;
        const name = chunk.readUInt32LE(attribute + 4);
        const dataType = chunk[attribute + 15];
        const data = chunk.readUInt32LE(attribute + 16);
        const text = dataType === TYPE_STRING ? strings[data] : undefined;
        if (ids[name] === VERSION_CODE && dataType === TYPE_DECIMAL) versionCode = data;
        else if (ids[name] === VERSION_NAME) versionName = text;
        else if (strings[name] === 'package') packageName = text;
      }
      if (!packageName || !versionCode || !versionName) break;
      return { packageName, versionCode, versionName };
    }
    at += size;
  }
  throw new ApkError('Não deu para ler a versão no APK.');
}

/** Confere e lê o APK. Qualquer problema vira `ApkError`. */
export function readApk(apk: Buffer): ApkInfo {
  try {
    const zip = openZip(apk);
    const certSha256 = verifySignature(apk, zip);
    return { ...readManifest(readEntry(apk, zip, 'AndroidManifest.xml')), certSha256 };
  } catch (error) {
    if (error instanceof ApkError) throw error;
    // Um deslocamento fora do arquivo, um certificado ou um conteúdo estragado.
    throw new ApkError('O APK está estragado.', { cause: error });
  }
}
