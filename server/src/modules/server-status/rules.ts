import type { components } from '@lar/contract/types';

export type ServerAlert = components['schemas']['ServerAlert'];

// Os limites são os de docs/08-operacao.md ("Acompanhar").
const STALE_MS = 36 * 60 * 60_000;
const B2_LIMIT_BYTES = 10_000_000_000;
const HD_DAYS = 7;
const DISK_PCT = 80;
const RESTORE_DAYS = 100;

const HOME_ZONE = 'America/Sao_Paulo';
const dayInHome = new Intl.DateTimeFormat('en-CA', { timeZone: HOME_ZONE });

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});
const instant = (value: unknown): number | null => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
};

/** Dias de calendário, no fuso da casa, entre `from` e `to`. */
const daysBetween = (from: number, to: number): number =>
  Math.round((Date.parse(dayInHome.format(to)) - Date.parse(dayInHome.format(from))) / 86_400_000);

/** `status` é o conteúdo do arquivo de situação, ou `null` se não deu para ler. */
export function alertsOf(status: unknown, now: Date): ServerAlert[] {
  const file = object(status);
  const finished = instant(file.finished_at);
  if (finished === null) return [{ kind: 'status_missing' }];

  const alerts: ServerAlert[] = [];
  const time = now.getTime();
  // Parado há mais tempo, "o backup de hoje falhou" não seria verdade.
  if (time - finished > STALE_MS) alerts.push({ kind: 'backup_stale', since: new Date(finished).toISOString() });
  else if (file.ok !== true) alerts.push({ kind: 'backup_failed' });

  const size = object(file.b2).size_bytes;
  if (typeof size === 'number' && size > B2_LIMIT_BYTES) alerts.push({ kind: 'b2_over_limit' });

  const hd = instant(object(file.hd).last_ok_at);
  if (hd === null) alerts.push({ kind: 'hd_never' });
  else if (daysBetween(hd, time) >= HD_DAYS) alerts.push({ kind: 'hd_stale', days: daysBetween(hd, time) });

  const used = object(file.disk).data_used_pct;
  if (typeof used === 'number' && used >= DISK_PCT) alerts.push({ kind: 'disk_high', pct: Math.round(used) });

  const restored = instant(file.last_restore_test);
  if (restored === null || daysBetween(restored, time) > RESTORE_DAYS) alerts.push({ kind: 'restore_test_late' });

  return alerts;
}
