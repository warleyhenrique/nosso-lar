// @vitest-environment happy-dom
// Critérios de docs/modulos/ajustes.md na web.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, ServerStatus } from '../src/api';
import { SettingsScreen } from '../src/settings';
import { backupLines, decimalSize } from '../src/settings-rules';

const anaMe = { user_id: 'u-ana', name: 'Ana', role: 'admin' } as Me;
const brunoMe = { user_id: 'u-bruno', name: 'Bruno', role: 'member' } as Me;

/** Quinta, 10/06/2027, 09:00 na casa. */
const NOW = new Date('2027-06-10T12:00:00Z');

const example: ServerStatus = {
  alerts: [{ kind: 'hd_stale', days: 9 }],
  backup: {
    finished_at: '2027-06-10T06:07:12.000Z',
    ok: true,
    b2_ok: true,
    b2_last_ok_at: '2027-06-10T06:06:40.000Z',
    b2_size_bytes: 3_221_225_472,
    hd_last_ok_at: '2027-06-01T06:07:02.000Z',
    restore_tested_on: '2027-04-02',
    disk_used_pct: 41,
  },
};
const release = {
  version_code: 57,
  version_name: '0.14.0',
  sha256: 'a'.repeat(64),
  size_bytes: 1,
  published_at: '2027-06-08T15:00:00Z',
};
const phone = (user: string, name: string) => ({
  id: name,
  user_id: user,
  name,
  app_version: '0.14.0',
  last_seen_at: '2027-06-10T11:30:00Z',
  push: true,
});

let status: ServerStatus;
let published: boolean;
let demoted: boolean;
let paths: string[];

beforeEach(() => {
  vi.stubEnv('TZ', 'America/Sao_Paulo');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  status = example;
  published = true;
  demoted = false;
  paths = [];
  window.localStorage.clear();
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    paths.push(path);
    if (path.endsWith('/server/status'))
      return demoted ? Response.json({ error: 'forbidden' }, { status: 403 }) : Response.json(status);
    if (path.endsWith('/app/release'))
      return published ? Response.json(release) : Response.json({ error: 'not_found' }, { status: 404 });
    return Response.json([phone('u-ana', 'Celular da Ana'), phone('u-bruno', 'Celular do Bruno')]);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Ajustes', () => {
  it('a admin vê o servidor, o backup e a versão publicada', async () => {
    render(<SettingsScreen me={anaMe} onExpired={() => {}} />);
    await screen.findByText('hoje às 03:07');
    for (const text of [
      '3,2 GB de 10 GB grátis',
      'última cópia em 01/06',
      '02/04/2027',
      '41% usado (no backup de hoje às 03:07)',
      '0.14.0 (57), em 08/06',
      'O HD do backup está sem cópia há 9 dias',
      'Precisa de atenção',
      'Celular da Ana',
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText('Celular do Bruno')).toBeNull();
  });

  it('o membro vê só os celulares dele, e a web não pede as rotas do servidor', async () => {
    render(<SettingsScreen me={brunoMe} onExpired={() => {}} />);
    await screen.findByText('Celular do Bruno');
    expect(screen.queryByText('Servidor da casa')).toBeNull();
    expect(screen.queryByText('Backup')).toBeNull();
    expect(screen.queryByText('Celular da Ana')).toBeNull();
    expect(paths.filter((path) => /server\/status|app\/release/.test(path))).toEqual([]);
  });

  it('o membro escolhe a Aparência, que fica só neste navegador', async () => {
    render(<SettingsScreen me={brunoMe} onExpired={() => {}} />);
    await screen.findByText('Celular do Bruno');
    const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect(pressed('Igual ao computador')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Escuro' }));
    expect(pressed('Escuro')).toBe('true');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('lar.appearance')).toBe('dark');
    expect(screen.getByText('Vale só para este navegador.')).toBeTruthy();
  });

  it('quem deixa de ser admin com a tela aberta perde os cartões e mantém os celulares', async () => {
    demoted = true;
    render(<SettingsScreen me={anaMe} onExpired={() => {}} />);
    await screen.findByText('Celular da Ana');
    expect(screen.queryByText('Servidor da casa')).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('sem versão publicada e sem arquivo de situação, não inventa dado', async () => {
    status = { alerts: [{ kind: 'status_missing' }] };
    published = false;
    render(<SettingsScreen me={anaMe} onExpired={() => {}} />);
    await screen.findByText('Nenhuma versão publicada ainda');
    expect(
      screen.getByText('Não encontrei a situação do backup. Confira o serviço de backup no servidor.'),
    ).toBeTruthy();
    expect(screen.queryByText('Backup')).toBeNull();
    expect(screen.queryByText('Disco de dados')).toBeNull();
  });
});

describe('textos do backup', () => {
  it('tamanho decimal, como o aviso dos 10 GB conta', () => {
    expect(decimalSize(10_000_000_000)).toBe('10,0 GB');
    expect(decimalSize(10_000_000_001)).toBe('10,0 GB');
    expect(decimalSize(512_000_000)).toBe('512 MB');
    expect(decimalSize(2_000)).toBe('2 KB');
  });

  it('falha, cópia antiga e o que nunca houve', () => {
    const lines = backupLines({ finished_at: '2027-06-09T06:07:00Z', ok: false, b2_ok: false }, NOW);
    expect(lines.map((line) => line.detail)).toEqual([
      'falhou ontem às 03:07',
      'ainda sem cópia',
      'ainda sem cópia',
      'nenhum anotado',
    ]);
    const old = backupLines(
      { finished_at: '2027-06-08T06:07:00Z', ok: false, b2_ok: false, b2_last_ok_at: '2027-06-07T06:00:00Z' },
      NOW,
    );
    expect(old[0]!.detail).toBe('falhou 08/06 às 03:07');
    expect(old[1]!.detail).toBe('falhou; última cópia em 07/06');
  });
});
