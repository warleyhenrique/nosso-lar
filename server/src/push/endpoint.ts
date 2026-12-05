const TOPIC = /^\/up[A-Za-z0-9_-]{1,64}$/;

/**
 * Confere o endereço de push que o celular mandou (docs/06-seguranca.md).
 * A API nunca faz pedido a ele: só guarda o tópico e publica no ntfy da casa.
 * Devolve o endereço sem a query, ou null se não for do ntfy da casa.
 */
export function parsePushEndpoint(raw: string, origin: string): string | null {
  if (raw.length > 512 || !/^[\x21-\x7e]+$/.test(raw) || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  const home = new URL(origin);
  if (url.protocol !== 'https:' || url.host !== home.host) return null;
  if (url.username || url.password || raw.includes('#')) return null;
  if (url.search !== '' && url.search !== '?up=1') return null;
  // O parser resolve "..": o caminho tem de ser o que veio escrito.
  if (!TOPIC.test(url.pathname) || !raw.split('?')[0]!.endsWith(url.pathname)) return null;
  if (raw.includes('/..') || raw.includes('/./') || /%2e/i.test(raw)) return null;
  return url.origin + url.pathname;
}

export const topicOf = (endpoint: string) => new URL(endpoint).pathname.slice(1);
