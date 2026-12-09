// @vitest-environment happy-dom
// Aparência na web (docs/modulos/ajustes.md, critérios 12 e 13).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APPEARANCE_KEY, chooseAppearance, readAppearance } from '../src/appearance';

const script = readFileSync(resolve(process.cwd(), 'public/appearance.js'), 'utf8');

let computerIsDark: boolean;
let listeners: (() => void)[];
const theme = () => document.documentElement.dataset.theme;
/** O que a página faz ao abrir. */
const openPage = () => new Function(script)();

beforeEach(() => {
  computerIsDark = false;
  listeners = [];
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return computerIsDark;
    },
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
  }));
  window.matchMedia = globalThis.matchMedia;
});

afterEach(() => vi.unstubAllGlobals());

describe('Aparência', () => {
  it('a página carrega o script no head, antes do app', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html.slice(0, html.indexOf('</head>'))).toContain('<script src="/appearance.js"></script>');
  });

  it('sem escolha, é igual ao computador e acompanha quando ele troca', () => {
    openPage();
    expect(readAppearance()).toBe('system');
    expect(theme()).toBe('light');
    computerIsDark = true;
    listeners.forEach((listener) => listener());
    expect(theme()).toBe('dark');
  });

  it('a escolha vale ao abrir a página e o computador não a muda', () => {
    window.localStorage.setItem(APPEARANCE_KEY, 'dark');
    openPage();
    expect(theme()).toBe('dark');
    listeners.forEach((listener) => listener());
    expect(theme()).toBe('dark');
  });

  it('escolher aplica na hora; voltar a "igual ao computador" apaga a chave', () => {
    chooseAppearance('dark');
    expect(theme()).toBe('dark');
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('dark');
    chooseAppearance('system');
    expect(theme()).toBe('light');
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBeNull();
  });
});
