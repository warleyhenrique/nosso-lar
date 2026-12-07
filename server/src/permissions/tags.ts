// Linha "Etiquetas" de docs/02-permissoes.md. Todos os papéis veem; até a F1.4 ninguém grava.
export const TAG_FIELDS = ['name', 'color', 'builtin'] as const;
export type TagField = (typeof TAG_FIELDS)[number];
