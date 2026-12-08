import type { components } from '@lar/contract/types';

export type ServerAlert = components['schemas']['ServerAlert'];
export type ServerBackup = components['schemas']['ServerBackup'];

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

/** O dia, na casa. O que já vem só como data (o teste de restauração) não troca de fuso. */
const dayOf = (value: string): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayInHome.format(Date.parse(value));

/** Dias de calendário entre o dia de `from` e o de `now`, no fuso da casa. */
const daysSince = (from: unknown, now: Date): number | null =>
  instant(from) === null
    ? null
    : Math.round((Date.parse(dayInHome.format(now)) - Date.parse(dayOf(from as string))) / 86_400_000);

/** `status` é o conteúdo do arquivo de situação, ou `null` se não deu para ler. */
export function alertsOf(status: unknown, now: Date): ServerAlert[] {
  const file = object(status);
  const finished = instant(file.finished_at);
  if (finished === null) return [{ kind: 'status_missing' }];

  const alerts: ServerAlert[] = [];
  const time = now.getTime();
  // Parado há mais tempo, "o backup de hoje falhou" não seria verdade.
  if (time - finished > STALE_MS) alerts.push({ kind: 'backup_stale', since: file.finished_at as string });
  else if (file.ok !== true) alerts.push({ kind: 'backup_failed' });

  const size = object(file.b2).size_bytes;
  if (typeof size === 'number' && size > B2_LIMIT_BYTES) alerts.push({ kind: 'b2_over_limit' });

  const hd = daysSince(object(file.hd).last_ok_at, now);
  if (hd === null) alerts.push({ kind: 'hd_never' });
  else if (hd >= HD_DAYS) alerts.push({ kind: 'hd_stale', days: hd });

  const used = object(file.disk).data_used_pct;
  if (typeof used === 'number' && used >= DISK_PCT) alerts.push({ kind: 'disk_high', pct: Math.round(used) });

  const restored = daysSince(file.last_restore_test, now);
  if (restored === null || restored > RESTORE_DAYS) alerts.push({ kind: 'restore_test_late' });

  return alerts;
}

/**
 * Os dados do último backup, campo a campo: o arquivo nunca sai como está.
 * Sem a hora, não há backup para contar.
 */
export function backupOf(status: unknown): ServerBackup | undefined {
  const file = object(status);
  const finished = instant(file.finished_at);
  if (finished === null) return undefined;

  const iso = (time: number) => new Date(time).toISOString();
  const b2 = object(file.b2);
  const backup: ServerBackup = { finished_at: iso(finished), ok: file.ok === true, b2_ok: b2.ok === true };

  const b2LastOk = instant(b2.last_ok_at);
  if (b2LastOk !== null) backup.b2_last_ok_at = iso(b2LastOk);
  if (typeof b2.size_bytes === 'number' && Number.isSafeInteger(b2.size_bytes) && b2.size_bytes >= 0)
    backup.b2_size_bytes = b2.size_bytes;
  const hdLastOk = instant(object(file.hd).last_ok_at);
  if (hdLastOk !== null) backup.hd_last_ok_at = iso(hdLastOk);
  const restored = file.last_restore_test;
  if (typeof restored === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(restored)) backup.restore_tested_on = restored;
  const used = object(file.disk).data_used_pct;
  if (typeof used === 'number' && Number.isFinite(used)) backup.disk_used_pct = Math.round(used);

  return backup;
}
