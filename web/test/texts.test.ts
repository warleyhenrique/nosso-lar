import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

const SOURCES = files(join(__dirname, '../src')).map((path) => [path, readFileSync(path, 'utf8')] as const);

// Termos que o glossário e docs/design/componentes.md proíbem nas telas.
const FORBIDDEN: [string, RegExp][] = [
  ['contagem "faltando" (use "para pegar")', /\d+ faltando|\}\s+faltando/],
  ['"Offline ok"', /Offline ok/],
  ['ação "Confirmar" ou "OK" sozinha', /action="(Confirmar|OK)"/],
  ['"Remover … dos favoritos" (use "Tirar … de sempre compramos")', /Remover .*favoritos/],
  ['"Usuário" como rótulo (o termo é "Login")', /label="Usuário"/],
];

describe('textos das telas', () => {
  for (const [name, pattern] of FORBIDDEN) {
    it(`não usa ${name}`, () => {
      const hits = SOURCES.filter(([, text]) => pattern.test(text)).map(([path]) => path);
      expect(hits).toEqual([]);
    });
  }
});
