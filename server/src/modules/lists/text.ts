/** Para comparar textos de item: sem acento, sem diferença de caixa e de espaços. */
export const textKey = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
