import { Writable } from 'node:stream';
import { expect } from 'vitest';
import { buildApp } from '../../src/app.js';
import type { AppOptions } from '../../src/app.js';
import type { Db } from '../../src/db/pool.js';
import { FAST_HASH } from './db.js';
import { addUser, PASSWORD } from './family.js';
import { SyncClient } from './sync-client.js';

export const csrf = { 'x-requested-with': 'lar' };
export const NOW = Date.parse('2027-06-10T09:00:00-03:00');

/** Casa de teste: banco limpo, relógio parado em "hoje", Ana (admin) e Bruno (member). */
export async function openHouse(db: Db, options: Partial<AppOptions> = {}) {
  await db.query(
    `truncate house_job, dose, medication, access_log, emergency_card, health_profile, health_professional, keep_offline, attachment, document, document_type, reminder_ack, reminder, event_exception, event, task_completion, task, tag, list, list_item, list_favorite, "group", person, "user", web_session, login_throttle, device, device_token, change_log,
     applied_change, blob, app_release restart identity cascade`,
  );
  const clock = { now: NOW };
  const log = { text: '' };
  const stream = new Writable({
    write(chunk, _encoding, done) {
      log.text += String(chunk);
      done();
    },
  });
  const app = await buildApp({
    homeName: 'Casa Souza',
    db,
    hashParams: FAST_HASH,
    now: () => new Date(clock.now),
    logger: { stream },
    ...options,
  });
  const ana = await addUser(db, 'ana');
  const bruno = await addUser(db, 'bruno', { role: 'member' });

  const phone = async (userId: string, deviceClock?: () => number) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: csrf,
      payload: { user_id: userId, password: PASSWORD, device_name: 'Celular de teste', app_version: '0.5.0 (1)' },
    });
    expect(response.statusCode).toBe(201);
    const { token } = response.json() as { token: string };
    return {
      client: new SyncClient(app, token, deviceClock),
      auth: { authorization: `Bearer ${token}` },
    };
  };

  const web = async (login: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/session',
      headers: csrf,
      payload: { login, password: PASSWORD, remember: false },
    });
    const cookie = response.cookies[0]!;
    return { ...csrf, cookie: `${cookie.name}=${cookie.value}` };
  };

  const people = async (headers: Record<string, string>) => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/people', headers });
    expect(response.statusCode).toBe(200);
    return response.json() as Array<Record<string, unknown> & { id: string; name: string }>;
  };

  return { app, db, clock, log, ana, bruno, phone, web, people };
}
