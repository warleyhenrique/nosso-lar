import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/theme.css', import.meta.url), 'utf8');

/** Lê `--nome: #hex;` de um bloco. */
function vars(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
}
const light = vars(css.slice(css.indexOf(':root {'), css.indexOf(":root[data-theme='dark']")));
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
  ['on-surface-variant', 'surface-bright'],
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-tertiary-container', 'tertiary-container'],
  ['on-error-container', 'error-container'],
  ['inverse-on-surface', 'inverse-surface'],
  ['primary', 'surface-bright'],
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
    });
  }

  it('cada texto escuro sobre o seu pastel: pelo menos 4,5:1 (vale para pessoas e etiquetas)', () => {
    for (const tone of ['butter', 'sky', 'sage', 'lavender', 'peach']) {
      expect(contrast(fixed[`on-pastel-${tone}`]!, fixed[`pastel-${tone}`]!), tone).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('estados no claro: texto sobre o container, 4,5:1', () => {
    expect(contrast(fixed['on-success-container']!, fixed['success-container']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fixed['on-warning-container']!, fixed['warning-container']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fixed['on-success']!, fixed['success']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fixed['on-warning']!, fixed['warning']!)).toBeGreaterThanOrEqual(4.5);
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
