/** Junta nomes de classe, ignorando o que for vazio. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** Foco do teclado, igual em tudo (docs/design/componentes.md). O contorno transparente aparece no contraste forçado do Windows. */
export const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-offset-2';

/** Estende a área de toque até 44 px sem mudar o tamanho à vista. */
export const HIT = "relative before:absolute before:-inset-1 before:content-['']";
