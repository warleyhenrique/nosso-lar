import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/theme.css', import.meta.url), 'utf8');

/** Lê `--nome: #hex;` de um bloco. */
function vars(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
}
const light = vars(css.slice(css.indexOf(':root {'), css.indexOf('@media screen')));
const dark = vars(css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf('/* Apaga')));
const fixed = Object.fromEntries(
  [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
);

function luminance(hex: string): number {
  const channel = (index: number) => {
    const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const TEXT_PAIRS: [string, string][] = [
  ['on-surface', 'surface'],
  ['on-surface', 'surface-bright'],
  ['on-surface', 'surface-container'],
  ['on-surface-variant', 'surface'],
  ['error', 'surface-container-low'],
  ['on-surface-variant', 'surface-bright'],
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-tertiary-container', 'tertiary-container'],
  ['on-error-container', 'error-container'],
  ['inverse-on-surface', 'inverse-surface'],
  ['primary', 'surface-bright'],
  ['on-surface', 'surface-container-low'],
  ['on-surface-variant', 'surface-container'],
  ['error', 'surface-bright'],
  ['on-error', 'error'],
  ['on-success', 'success'],
  ['on-success-container', 'success-container'],
  ['on-warning', 'warning'],
  ['on-warning-container', 'warning-container'],
  ['inverse-primary', 'inverse-surface'],
  ['on-surface-variant', 'surface-container-low'],
  ['primary', 'surface'],
  ['primary', 'surface-container'],
  ['primary', 'surface-container-low'],
  ['on-surface', 'surface-container-high'],
];

describe('contraste do tema', () => {
  for (const [name, set] of [
    ['claro', light],
    ['escuro', dark],
  ] as const) {
    it(`texto sobre fundo no modo ${name}: pelo menos 4,5:1`, () => {
      for (const [text, background] of TEXT_PAIRS) {
        expect(set[text], text).toBeTruthy();
        expect(contrast(set[text]!, set[background]!), `${text} sobre ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`a borda de campo e o ícone sem texto no modo ${name}: pelo menos 3:1`, () => {
      expect(contrast(set['outline']!, set['surface-bright']!)).toBeGreaterThanOrEqual(3);
      expect(contrast(set['outline']!, set['surface']!)).toBeGreaterThanOrEqual(3);
      for (const color of ['primary', 'secondary', 'success', 'warning', 'error'])
        expect(contrast(set[color]!, set['surface-bright']!), color).toBeGreaterThanOrEqual(3);
    });
  }

  it('cada texto escuro sobre o seu pastel: pelo menos 4,5:1 (vale para pessoas e etiquetas)', () => {
    for (const tone of ['butter', 'sky', 'sage', 'lavender', 'peach']) {
      expect(contrast(fixed[`on-pastel-${tone}`]!, fixed[`pastel-${tone}`]!), tone).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('os dois modos', () => {
  const tokens = readFileSync(new URL('../../docs/design/tokens.md', import.meta.url), 'utf8');

  it('as cores de theme.css são as das colunas Claro e Escuro de tokens.md', () => {
    const rows = tokens.split(/\r?\n/).flatMap((line) => {
      const cells = line.split('|').slice(1, -1);
      const [names, lightHex, darkHex] = [cells[0], cells[1], cells[2]].map((cell) =>
        [...(cell ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]!),
      );
      if (!lightHex?.[0]?.startsWith('#') || !darkHex?.[0]?.startsWith('#')) return [];
      return names!.map((name) => ({ name, light: lightHex[0]!.toLowerCase(), dark: darkHex[0]!.toLowerCase() }));
    });
    expect(rows.length).toBeGreaterThan(35);
    for (const row of rows) {
      if (row.name === 'accent' || row.name === 'scrim') {
        expect(fixed[row.name], row.name).toBe(row.light);
        expect(row.dark, row.name).toBe(row.light);
        continue;
      }
      expect(light[row.name], `${row.name} claro`).toBe(row.light);
      expect(dark[row.name], `${row.name} escuro`).toBe(row.dark);
    }
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it('o escuro vale só na tela (o papel sai claro) e escurece os controles do navegador', () => {
    expect(css).toMatch(/@media screen \{\s*:root\[data-theme='dark'\] \{\s*color-scheme: dark;/);
    expect(css.split(":root[data-theme='dark']").length).toBe(2);
  });
});

describe('nada fora do sistema', () => {
  const files = (dir: URL): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(new URL(`${entry.name}/`, dir)) : [fileURLToPath(new URL(entry.name, dir))],
    );
  const sources = files(new URL('../src/', import.meta.url)).filter((file) => /\.tsx?$/.test(file));

  it('o código não usa style=, dark:, light- nem cor arbitrária', () => {
    expect(sources.length).toBeGreaterThan(5);
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/\sstyle=\{?["'{]/);
      expect(text, file).not.toMatch(/["'\s]dark:/);
      expect(text, file).not.toMatch(/["'\s]light-[a-z]/);
      expect(text, file).not.toMatch(/-\[#[0-9a-f]/i);
    }
  });
});

describe('arquivo do tema', () => {
  it('todo comentário fecha (um aberto apaga o resto do CSS sem erro)', () => {
    expect(css.split('/*').length).toBe(css.split('*/').length);
  });
  it('não sobrou CSS antigo', () => {
    expect(css).not.toMatch(/tokens\.css|app\.css/);
  });
});
