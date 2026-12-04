import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';

type Hello = components['schemas']['Hello'];

export async function helloRoutes(
  app: FastifyInstance,
  { homeName, schema }: { homeName: string; schema: object },
): Promise<void> {
  app.get('/hello', { schema: { response: { 200: schema } } }, async (): Promise<Hello> => {
    // Usuários só passam a existir na F0.3.
    return { home_name: homeName, users: [] };
  });
}
