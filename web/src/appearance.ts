// A escolha de Aparência deste navegador (docs/modulos/ajustes.md). Não vai para a casa.
// public/appearance.js aplica a mesma regra ao abrir a página e quando o computador troca de modo.
export type Appearance = 'system' | 'light' | 'dark';

export const APPEARANCE_KEY = 'lar.appearance';

export function readAppearance(): Appearance {
  const stored = window.localStorage.getItem(APPEARANCE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function chooseAppearance(choice: Appearance): void {
  if (choice === 'system') window.localStorage.removeItem(APPEARANCE_KEY);
  else window.localStorage.setItem(APPEARANCE_KEY, choice);
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
