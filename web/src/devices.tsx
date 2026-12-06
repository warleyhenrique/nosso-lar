import { useCallback, useEffect, useState } from 'react';
import { listDevices, revokeDevice } from './api';
import type { ApiError, Device, Me } from './api';
import { ConfirmDialog, LarButton, Notice, PersonAvatar } from './components';
import { formatSeen } from './dates';
import { errorMessage, OFFLINE } from './messages';

const EMPTY = 'Nenhum celular conectado ainda. Instale o Nosso Lar no celular e conecte com seu login.';

/** Família > Celulares (docs/modulos/familia-e-pessoas.md). Com `userId`, só os dessa pessoa. */
export function DevicesScreen({ me, userId, onExpired }: { me: Me; userId?: string; onExpired: () => void }) {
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
        setDevices(userId ? result.data.filter((device) => device.user_id === userId) : result.data);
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
      {/* O admin já vê o nome da parte no seletor do alto. */}
      {userId ? (
        <h3>Celulares</h3>
      ) : (
        <h2 className={me.role === 'admin' ? 'lar-visually-hidden' : undefined}>
          {me.role === 'admin' ? 'Celulares' : 'Seus celulares'}
        </h2>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {error && !devices && <LarButton onClick={() => void load()}>Tentar de novo</LarButton>}
      {devices?.length === 0 && <p>{userId ? 'Nenhum celular conectado.' : EMPTY}</p>}
      {devices && devices.length > 0 && (
        <>
          <div className="lar-table">
            <table>
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th>Celular</th>
                  <th>Último acesso</th>
                  <th>Versão</th>
                  <th>Avisos na hora</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {devices.map((device) => (
                  <tr key={device.id}>
                    <td>
                      {/* Só a inicial vem do servidor aqui. */}
                      <PersonAvatar name={device.initial} color={device.color} size={32} decorative />
                      {device.person_name}
                    </td>
                    <td>{device.name}</td>
                    <td>{formatSeen(new Date(device.last_seen_at), new Date())}</td>
                    <td>{device.app_version ?? '—'}</td>
                    <td>{device.push ? 'Sim' : 'Não'}</td>
                    <td>
                      <LarButton variant="ghost" onClick={() => setAsking(device)}>
                        Desconectar
                      </LarButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="entry__support">O último acesso é atualizado no máximo a cada hora.</p>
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
