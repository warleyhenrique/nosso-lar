import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface HashParams {
  /** Memória em KiB. */
  memory: number;
  passes: number;
  parallelism: number;
}

export const DEFAULT_HASH_PARAMS: HashParams = { memory: 65_536, passes: 2, parallelism: 1 };

export const MIN_LENGTH = 10;
export const MAX_LENGTH = 256;

const PORTUGUESE = [
  '1234567890a', 'abcd123456', 'brasil1234', 'brasil2026', 'brasil2027', 'senha12345', 'senha123456',
  'minhasenha', 'minhasenha1', 'minhasenha123', 'mudar12345', 'trocar1234', 'flamengo123', 'corinthians',
  'corinthians1', 'palmeiras123', 'saopaulo123', 'nossolar123', 'nossolar2027', 'familia123', 'familia1234',
  'jesuscristo', 'deusefiel123', 'amorzinho123', 'felicidade',
];

const common = new Set(
  [...readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8').split(/\r?\n/), ...PORTUGUESE]
    .filter(Boolean)
    .map((password) => password.toLowerCase()),
);

export type PolicyError = 'too_short' | 'too_long' | 'too_common';

export function checkPolicy(password: string, login: string): PolicyError | null {
  const normalized = password.normalize('NFC');
  const length = [...normalized].length;
  if (length < MIN_LENGTH) return 'too_short';
  if (length > MAX_LENGTH) return 'too_long';
  const lower = normalized.toLowerCase();
  if (common.has(lower) || lower.includes(login.toLowerCase())) return 'too_common';
  return null;
}

// Cada cálculo usa 64 MB: no máximo 2 ao mesmo tempo.
let running = 0;
const waiting: (() => void)[] = [];

async function derive(password: string, salt: Buffer, params: HashParams, length: number): Promise<Buffer> {
  if (running < 2) running++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      argon2(
        'argon2id',
        { message: password.normalize('NFC'), nonce: salt, tagLength: length, ...params },
        (error, key) => (error ? reject(error) : resolve(key)),
      );
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

const encode = (buffer: Buffer): string => buffer.toString('base64').replace(/=+$/, '');
const header = ({ memory, passes, parallelism }: HashParams): string =>
  `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$`;

/** Hash no formato PHC: $argon2id$v=19$m=65536,t=2,p=1$sal$hash */
export async function hashPassword(password: string, params: HashParams = DEFAULT_HASH_PARAMS): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, params, 32);
  return `${header(params)}${encode(salt)}$${encode(key)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!match) throw new Error('Hash de senha em formato desconhecido.');
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const params = { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) };
  const key = await derive(password, Buffer.from(salt!, 'base64'), params, expected.length);
  return timingSafeEqual(key, expected);
}

export function needsRehash(stored: string, params: HashParams = DEFAULT_HASH_PARAMS): boolean {
  return !stored.startsWith(header(params));
}
