// Aparência (docs/modulos/ajustes.md). Roda antes da página aparecer, para ela não piscar clara.
// É um arquivo da casa porque a CSP não deixa script dentro do HTML. A chave é a mesma de src/appearance.ts.
/* global window, document */
(() => {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    let choice = null;
    try {
      choice = window.localStorage.getItem('lar.appearance');
    } catch {
      // Navegador que não deixa guardar: segue o computador.
    }
    const dark = choice === 'dark' || (choice !== 'light' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  };
  apply();
  system.addEventListener('change', apply);
  window.addEventListener('storage', apply);
})();
