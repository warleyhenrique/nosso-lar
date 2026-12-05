import type { FastifyError, FastifyInstance } from 'fastify';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Cabeçalhos, CSRF e formato dos erros. Registrar antes das rotas. */
export function secure(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    // Vale para toda rota que muda dados, sem depender do texto da URL.
    if (!SAFE_METHODS.has(request.method) && request.headers['x-requested-with'] !== 'lar') {
      return reply.code(403).send({ error: 'csrf' });
    }
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    // 413 é o corpo grande demais: o app divide o lote e tenta de novo.
    if (status < 500) return reply.code(status).send({ error: status === 413 ? 'too_large' : 'invalid_request' });
    // Sem a mensagem: a do Postgres pode trazer o valor, que é dado da família.
    const where = error.stack?.split('\n').filter((line) => line.startsWith('    at '));
    request.log.error({ name: error.name, code: error.code, where }, 'erro na API');
    return reply.code(500).send({ error: 'internal' });
  });
}
