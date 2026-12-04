import type { components, paths } from '@lar/contract/types';
import createClient from 'openapi-fetch';
import type { ClientOptions } from 'openapi-fetch';

export type Hello = components['schemas']['Hello'];

export async function getHello(options: ClientOptions = {}): Promise<Hello> {
  const client = createClient<paths>({ baseUrl: '/api/v1', ...options });
  const { data } = await client.GET('/hello');
  if (!data) throw new Error('A casa não respondeu.');
  return data;
}
