import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CSP } from '../vite.config';

describe('CSP da prévia', () => {
  it('é a mesma que a API manda', () => {
    const server = readFileSync(new URL('../../server/src/http/security.ts', import.meta.url), 'utf8');
    const lines = [...server.matchAll(/^\s+"([^"]+)",$/gm)].map((match) => match[1]);
    expect(lines.join('; ')).toBe(CSP);
  });
});
