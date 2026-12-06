import { useCallback, useEffect, useState } from 'react';
import { listDevices, revokeDevice } from './api';
import type { ApiError, Device } from './api';
import { ConfirmDialog, IconTile, LarButton, Notice } from './components';
import { formatSeen } from './dates';
import { errorMessage, OFFLINE } from './messages';

const EMPTY = 'Nenhum celular conectado ainda. Instale o Nosso Lar no celular e conecte com seu login.';

/** Família > pessoa > Celulares (docs/modulos/familia-e-pessoas.md). */
export function DevicesScreen({
  userId,
  self,
  onExpired,
}: {
  userId: string;
  /** Os celulares são de quem está usando. */
  self: boolean;
  onExpired: () => void;
}) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<Device | null>(null);

  // Só a sessão encerrada volta para Entrar; o resto aparece na tela.
  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      const result = await listDevices();
      if (result.data) {
        setDevices(result.data.filter((device) => device.user_id === userId));
        setError('');
      } else fail(result.error);
    } catch {
      setError(OFFLINE);
    }
  }, [fail, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function disconnect(device: Device) {
    setAsking(null);
    try {
      const problem = await revokeDevice(device.id);
      // not_found: alguém já tirou da lista; recarregar mostra o que vale.
      if (problem && problem.error !== 'not_found') return fail(problem);
      await load();
    } catch {
      setError(OFFLINE);
    }
  }

  return (
    <>
      <h3 className="m-0 font-display text-title-md text-on-surface">Celulares</h3>
      {error && <Notice kind="error">{error}</Notice>}
      {error && !devices && <LarButton onClick={() => void load()}>Tentar de novo</LarButton>}
      {devices?.length === 0 && <p className="m-0 text-body-md text-on-surface-variant">{self ? EMPTY : 'Nenhum celular conectado.'}</p>}
      {devices && devices.length > 0 && (
        <>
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
                      `último acesso: ${formatSeen(new Date(device.last_seen_at), new Date())}`,
                      device.app_version && `versão ${device.app_version}`,
                      `avisos na hora: ${device.push ? 'sim' : 'não'}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <LarButton variant="ghost" size="sm" onClick={() => setAsking(device)}>
                  Desconectar
                </LarButton>
              </li>
            ))}
          </ul>
          <p className="m-0 text-body-sm text-on-surface-variant">O último acesso é atualizado no máximo a cada hora.</p>
        </>
      )}
      {asking && (
        <ConfirmDialog
          title={`Desconectar o ${asking.name}?`}
          action="Desconectar"
          onCancel={() => setAsking(null)}
          onConfirm={() => void disconnect(asking)}
        >
          Na próxima conexão, o app apaga os dados da casa desse celular. Para usar de novo, é preciso conectar com a
          senha.
        </ConfirmDialog>
      )}
    </>
  );
}
