// Regras de docs/modulos/ajustes.md, as mesmas do app (SettingsRules.kt). A tela só desenha o que sai daqui.
import type { components } from '@lar/contract/types';
import type { AppRelease } from './api';
import { homeToday } from './task-rules';

export type ServerBackup = components['schemas']['ServerBackup'];

const HOUR = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

const shortDay = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;
const fullDay = (day: string) => `${shortDay(day)}/${day.slice(0, 4)}`;

/** "hoje às 03:07", "ontem às 03:07" ou "08/06 às 03:07", no fuso da casa. */
export function moment(instant: string, now: Date): string {
  const at = new Date(instant);
  const day = homeToday(at);
  const yesterday = new Date(Date.parse(homeToday(now)) - 86_400_000).toISOString().slice(0, 10);
  const name = day === homeToday(now) ? 'hoje' : day === yesterday ? 'ontem' : shortDay(day);
  return `${name} às ${HOUR.format(at)}`;
}

const oneDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Em unidades decimais, como o B2 cobra e o aviso dos 10 GB conta. */
export function decimalSize(bytes: number): string {
  if (bytes >= 1e9) return `${oneDecimal.format(bytes / 1e9)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}

export function backupLines(backup: ServerBackup, now: Date): { term: string; detail: string }[] {
  const lastB2 = backup.b2_last_ok_at ? shortDay(homeToday(new Date(backup.b2_last_ok_at))) : '';
  const b2 = !backup.b2_ok
    ? lastB2
      ? `falhou; última cópia em ${lastB2}`
      : 'ainda sem cópia'
    : backup.b2_size_bytes === undefined
      ? 'ainda sem cópia'
      : `${decimalSize(backup.b2_size_bytes)} de 10 GB grátis`;
  return [
    { term: 'Último backup', detail: `${backup.ok ? '' : 'falhou '}${moment(backup.finished_at, now)}` },
    { term: 'B2', detail: b2 },
    {
      term: 'HD',
      detail: backup.hd_last_ok_at
        ? `última cópia em ${shortDay(homeToday(new Date(backup.hd_last_ok_at)))}`
        : 'ainda sem cópia',
    },
    {
      term: 'Teste de restauração',
      detail: backup.restore_tested_on ? fullDay(backup.restore_tested_on) : 'nenhum anotado',
    },
  ];
}

/** `undefined` quando o arquivo de situação não tem o uso do disco. */
export function diskText(backup: ServerBackup, now: Date): string | undefined {
  if (backup.disk_used_pct === undefined) return undefined;
  return `${backup.disk_used_pct}% usado (no backup de ${moment(backup.finished_at, now)})`;
}

export function publishedText(release: AppRelease | null): string {
  if (!release) return 'Nenhuma versão publicada ainda';
  const day = shortDay(homeToday(new Date(release.published_at)));
  return `${release.version_name} (${release.version_code}), em ${day}`;
}
