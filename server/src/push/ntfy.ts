import type { Send } from './notifier.js';

/** Publica no ntfy da casa, pela rede interna do Compose. */
export function ntfySender(url: string, token: string): Send {
  return async (topic, body) => {
    const response = await fetch(`${url}/${topic}?up=1`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '3600',
      },
      body: new Uint8Array(body),
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    await response.body?.cancel();
    return response.status;
  };
}
