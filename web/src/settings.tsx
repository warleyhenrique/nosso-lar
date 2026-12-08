import { useCallback, useEffect, useState } from 'react';
import { getAppRelease, getServerStatus, listDevices } from './api';
import type { ApiError, AppRelease, Device, Me, ServerStatus } from './api';
import { DescriptionList, IconTile, LarButton, LarCard, Notice, PageHeader, StatusBadge } from './components';
import { formatSeen } from './dates';
import { errorMessage, OFFLINE } from './messages';
import { backupLines, diskText } from './settings-rules';
import { adminText } from './today-rules';
import { homeToday } from './task-rules';

export const SETTINGS_PATH = '/ajustes';

const CARD_TITLE = 'm-0 font-display text-title-md text-on-surface';
const SUPPORT = 'm-0 text-body-md text-on-surface-variant';

type Loaded = {
  devices: Device[];
  /** Só para o admin: os outros nem pedem. */
  server?: { status: ServerStatus; release: AppRelease | null };
};

/** Ajustes (docs/modulos/ajustes.md): o servidor da casa para o admin, os próprios celulares para todos. */
export function SettingsScreen({ me, onExpired }: { me: Me; onExpired: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState('');
  const isAdmin = me.role === 'admin';

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      const [devices, status, release] = await Promise.all([
        listDevices(),
        isAdmin ? getServerStatus() : null,
        isAdmin ? getAppRelease() : null,
      ]);
      const problem = devices.error ?? status?.error ?? release?.error;
      if (problem) return fail(problem);
      setLoaded({
        devices: devices.data!.filter((device) => device.user_id === me.user_id),
        server: status ? { status: status.data!, release: release!.data! } : undefined,
      });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail, isAdmin, me.user_id]);

  useEffect(() => {
    void load();
    // A web é só online: ao voltar para a aba, busca de novo.
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Ajustes" />
      {error && (
        <Notice
          kind="error"
          action={
            <LarButton variant="ghost" size="sm" onClick={() => void load()}>
              Tentar de novo
            </LarButton>
          }
        >
          {error}
        </Notice>
      )}
      {loaded?.server && <ServerCards {...loaded.server} />}
      {loaded && <MyDevices devices={loaded.devices} />}
    </div>
  );
}

function ServerCards({ status, release }: { status: ServerStatus; release: AppRelease | null }) {
  const now = new Date();
  const alerts = status.alerts.flatMap((alert) => adminText(alert) ?? []);
  const backup = status.backup;
  const disk = backup && diskText(backup, now);
  const published = release
    ? `${release.version_name} (${release.version_code}), em ${homeToday(new Date(release.published_at))
        .split('-')
        .reverse()
        .slice(0, 2)
        .join('/')}`
    : 'Nenhuma versão publicada ainda';

  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <LarCard>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={CARD_TITLE}>Servidor da casa</h2>
            <StatusBadge tone={alerts.length ? 'warning' : 'success'}>
              {alerts.length ? 'Precisa de atenção' : 'Em dia'}
            </StatusBadge>
          </div>
          {alerts.map((text) => (
            <Notice key={text} kind="attention">
              {text}
            </Notice>
          ))}
          <DescriptionList
            items={[
              { term: 'Endereço', detail: <code className="font-mono text-mono-sm">{window.location.host}</code> },
              ...(disk ? [{ term: 'Disco de dados', detail: disk }] : []),
              { term: 'Versão do app publicada', detail: published },
            ]}
          />
        </div>
      </LarCard>
      {backup && (
        <LarCard>
          <div className="flex flex-col gap-4">
            <h2 className={CARD_TITLE}>Backup</h2>
            <DescriptionList items={backupLines(backup, now)} />
          </div>
        </LarCard>
      )}
    </div>
  );
}

function MyDevices({ devices }: { devices: Device[] }) {
  return (
    <LarCard>
      <div className="flex flex-col gap-3">
        <h2 className={CARD_TITLE}>Seus celulares</h2>
        {devices.length === 0 ? (
          <p className={SUPPORT}>Você ainda não conectou nenhum celular.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {devices.map((device) => (
              <li
                key={device.id}
                className="flex min-h-14 items-center gap-3 border-b border-outline-variant/60 last:border-b-0"
              >
                <IconTile icon="phone" tone="neutral" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <strong className="text-label-lg text-on-surface">{device.name}</strong>
                  <span className="text-body-sm text-on-surface-variant">
                    {[
                      device.app_version && `versão ${device.app_version}`,
                      `último acesso: ${formatSeen(new Date(device.last_seen_at), new Date())}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className={SUPPORT}>Lembretes, aniversários e espaço dos arquivos se ajustam no app, em Mais &gt; Ajustes.</p>
      </div>
    </LarCard>
  );
}
