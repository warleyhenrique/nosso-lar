import { createCipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

const RECORD_SIZE = 4096;

const derive = (ikm: Buffer, salt: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', ikm, salt, info, length));

/** Chave efêmera e sal fixos: só para o teste com o exemplo da RFC. */
export interface Fixed {
  salt: Buffer;
  privateKey: Buffer;
}

/**
 * Cifra uma mensagem de push como manda o padrão UnifiedPush (RFC 8291, formato aes128gcm).
 * `key` é a chave pública do celular e `auth` o segredo dele, os dois em base64url.
 */
export function encrypt(message: Buffer, key: string, auth: string, fixed?: Fixed): Buffer {
  const devicePublic = Buffer.from(key, 'base64url');
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const serverPublic = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);

  const info = Buffer.concat([Buffer.from('WebPush: info\0'), devicePublic, serverPublic]);
  const ikm = derive(ecdh.computeSecret(devicePublic), Buffer.from(auth, 'base64url'), info, 32);
  const contentKey = derive(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = derive(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
  // O byte 2 marca o último (e único) registro.
  const body = Buffer.concat([
    cipher.update(Buffer.concat([message, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(serverPublic.length, 20);
  return Buffer.concat([header, serverPublic, body]);
}

/** A chave e o segredo servem para cifrar? Um ponto fora da curva só falharia na hora do envio. */
export function validKeys(key: string, auth: string): boolean {
  try {
    if (Buffer.from(auth, 'base64url').length !== 16) return false;
    if (Buffer.from(key, 'base64url').length !== 65) return false;
    encrypt(Buffer.alloc(0), key, auth);
    return true;
  } catch {
    return false;
  }
}
