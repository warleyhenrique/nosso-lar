import type { components, paths } from '@lar/contract/types';
import createClient from 'openapi-fetch';
import type { ClientOptions } from 'openapi-fetch';

export type Hello = components['schemas']['Hello'];
export type Me = components['schemas']['Me'];
export type ApiError = components['schemas']['Error'];

export const IDLE_MS = 15 * 60_000;
const ACTIVITY_KEY = 'lar.lastCall';

/** Quando este navegador falou com a casa pela última vez, em qualquer aba. */
export const lastCall = (): number => Number(localStorage.getItem(ACTIVITY_KEY) ?? 0);

function client(options: ClientOptions = {}) {
  return createClient<paths>({
    baseUrl: '/api/v1',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'lar' },
    fetch: async (request) => {
      localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      return globalThis.fetch(request);
    },
    ...options,
  });
}

export async function getHello(options: ClientOptions = {}): Promise<Hello> {
  const { data } = await client(options).GET('/hello');
  if (!data) throw new Error('A casa não respondeu.');
  return data;
}

type Result<T> = { data: T; error?: undefined } | { data?: undefined; error: ApiError };

// Sem corpo de erro reconhecível (proxy fora do ar, por exemplo), é falha de conexão.
function failure(error: unknown): { error: ApiError } {
  if (error && typeof error === 'object' && 'error' in error) return { error: error as ApiError };
  throw new Error('A casa não respondeu.');
}

export async function getSession(): Promise<Result<Me>> {
  const { data, error } = await client().GET('/session');
  return data ? { data } : failure(error);
}

export async function login(body: components['schemas']['LoginRequest']): Promise<Result<Me>> {
  const { data, error } = await client().POST('/session', { body });
  return data ? { data } : failure(error);
}

export async function logout(): Promise<void> {
  const { response } = await client().DELETE('/session');
  if (!response.ok) throw new Error('Não deu para sair.');
}

export async function changePassword(newPassword: string): Promise<ApiError | null> {
  const { response, error } = await client().POST('/me/password', {
    body: { new_password: newPassword },
  });
  return response.ok ? null : failure(error).error;
}
