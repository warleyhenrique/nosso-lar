import type { Me } from '../auth/session.js';

// Linha "Ver e baixar a versão do app" de docs/02-permissoes.md. Publicar é só pelo CLI do servidor.
export const canGetApp = (actor: Pick<Me, 'role'>): boolean => ['admin', 'member', 'child'].includes(actor.role);
