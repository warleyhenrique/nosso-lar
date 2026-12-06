import { useCallback, useEffect, useState } from 'react';
import {
  createUser,
  listPeople,
  listUsers,
  resetUserPassword,
  updateUser,
  photoUrl,
} from './api';
import type { ApiError, Me, Person, User } from './api';
import { ConfirmDialog, LarButton, LarChip, LarTextField, Notice, PersonAvatar } from './components';
import { errorMessage, NEEDS_HOME, OFFLINE } from './messages';

export const ROLES = { admin: 'Admin', member: 'Membro', child: 'Criança' } as const;

const shown = (person: Person) => person.nickname || person.name.split(/\s+/)[0]!;

interface Callbacks {
  /** Recarregar o que mostra usuários. */
  onChanged: () => void;
  /** Mudou o próprio acesso: a sessão precisa ser lida de novo. */
  onSelfChanged: () => void;
  onExpired: () => void;
}

type Dialog = 'give' | 'deactivate' | 'reset' | 'demote';

/** O acesso de uma pessoa (só o admin vê): dar, mudar o papel, desativar e redefinir a senha. */
export function AccessActions({
  me,
  person,
  user,
  onChanged,
  onSelfChanged,
  onExpired,
}: { me: Me; person: Person; user: User | undefined } & Callbacks) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const name = shown(person);
  const self = user?.id === me.user_id;

  /** Nada fica pendente: sem a casa, a ação não acontece. */
  async function run(action: () => Promise<ApiError | null>) {
    setBusy(true);
    setError('');
    try {
      const problem = await action();
      if (!problem) setDialog(null);
      else if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    } catch {
      setError(NEEDS_HOME);
    } finally {
      setBusy(false);
    }
  }

  const change = (fields: { role?: 'admin' | 'member'; active?: boolean }) =>
    run(async () => {
      const problem = await updateUser(user!.id, fields);
      if (problem) return problem;
      if (self) onSelfChanged();
      onChanged();
      return null;
    });

  const give = () =>
    run(async () => {
      const result = await createUser({ person_id: person.id, login: login.trim(), role });
      if (result.error) {
        // Só aqui `invalid_request` quer dizer que o login não serve.
        return result.error.error === 'invalid_request' ? { error: 'invalid_login' } : result.error;
      }
      setPassword(result.data.temporary_password);
      onChanged();
      return null;
    });

  const reset = () =>
    run(async () => {
      const result = await resetUserPassword(user!.id);
      if (result.error) return result.error;
      setPassword(result.data.temporary_password);
      return null;
    });

  const close = () => {
    setDialog(null);
    setError('');
  };

  return (
    <>
      {error && !dialog && <Notice kind="error">{error}</Notice>}
      {!user && (
        <LarButton
          onClick={() => {
            setLogin('');
            setRole('member');
            setDialog('give');
          }}
        >
          Dar acesso
        </LarButton>
      )}
      {user?.active && (
        <>
          <LarButton
            variant="ghost"
            disabled={busy}
            onClick={() => {
              // Quem tira o próprio papel não consegue desfazer sozinho.
              if (self && user.role === 'admin') setDialog('demote');
              else void change({ role: user.role === 'admin' ? 'member' : 'admin' });
            }}
          >
            {user.role === 'admin' ? 'Tornar membro' : 'Tornar admin'}
          </LarButton>
          {!self && (
            <>
              <LarButton variant="ghost" onClick={() => setDialog('reset')}>
                Redefinir senha
              </LarButton>
              <LarButton variant="ghost" onClick={() => setDialog('deactivate')}>
                Desativar acesso
              </LarButton>
            </>
          )}
        </>
      )}
      {user && !user.active && (
        <LarButton variant="ghost" disabled={busy} onClick={() => void change({ active: true })}>
          Reativar acesso
        </LarButton>
      )}

      {dialog === 'give' && (
        <ConfirmDialog
          title={`Dar acesso a ${name}`}
          action="Dar acesso"
          danger={false}
          disabled={busy || !login.trim()}
          onCancel={close}
          onConfirm={() => void give()}
        >
          <LarTextField
            label="Login"
            value={login}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={64}
            onChange={(event) => setLogin(event.target.value)}
          />
          <label className="entry__remember">
            Papel
            <select value={role} onChange={(event) => setRole(event.target.value as 'admin' | 'member')}>
              <option value="member">Membro</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          {person.lives_here === false && (
            <p className="entry__support">
              Como não mora na casa, {name} não aparece em "Quem está usando?" no celular. O acesso é só pelo site.
            </p>
          )}
          {error && <Notice kind="error">{error}</Notice>}
        </ConfirmDialog>
      )}
      {dialog === 'deactivate' && (
        <ConfirmDialog
          title={`Desativar o acesso de ${name}?`}
          action="Desativar"
          disabled={busy}
          onCancel={close}
          onConfirm={() => void change({ active: false })}
        >
          <p>Não entra mais, e os celulares dessa pessoa são desconectados. O cadastro continua.</p>
          {error && <Notice kind="error">{error}</Notice>}
        </ConfirmDialog>
      )}
      {dialog === 'demote' && (
        <ConfirmDialog
          title="Deixar de ser admin?"
          action="Confirmar"
          disabled={busy}
          onCancel={close}
          onConfirm={() => void change({ role: 'member' })}
        >
          <p>Você não consegue desfazer sozinho: outro admin precisa devolver o papel.</p>
          {error && <Notice kind="error">{error}</Notice>}
        </ConfirmDialog>
      )}
      {dialog === 'reset' && (
        <ConfirmDialog
          title={`Redefinir a senha de ${name}?`}
          action="Redefinir"
          disabled={busy}
          onCancel={close}
          onConfirm={() => void reset()}
        >
          <p>A senha atual deixa de valer. Os celulares conectados continuam.</p>
          {error && <Notice kind="error">{error}</Notice>}
        </ConfirmDialog>
      )}
      {password && (
        <Notice
          kind="info"
          action={
            <LarButton variant="ghost" onClick={() => setPassword('')}>
              Já anotei
            </LarButton>
          }
        >
          Senha temporária de {name}: <strong>{password}</strong>. Anote agora: ela não aparece de novo.
        </Notice>
      )}
    </>
  );
}

/** Família > Acesso: usuários e papéis (só o admin). */
export function AccessScreen({ me, onSelfChanged, onExpired }: { me: Me } & Omit<Callbacks, 'onChanged'>) {
  const [data, setData] = useState<{ people: Person[]; users: User[] } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [people, users] = await Promise.all([listPeople(), listUsers()]);
      const problem = people.error ?? users.error;
      if (problem) {
        if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
        else setError(errorMessage(problem));
        return;
      }
      setData({ people: people.data!, users: users.data! });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [onExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="access">
      <h2 className="lar-visually-hidden">Acesso</h2>
      {error && <Notice kind="error">{error}</Notice>}
      {error && !data && <LarButton onClick={() => void load()}>Tentar de novo</LarButton>}
      {data && (
        <div className="lar-table">
          <table>
            <thead>
              <tr>
                <th>Pessoa</th>
                <th>Login</th>
                <th>Papel</th>
                <th>Situação</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {data.users.map((user) => {
                // Pessoa apagada leva o acesso junto: não aparece.
                const person = data.people.find((item) => item.id === user.person_id);
                return (
                  person && (
                    <tr key={user.id}>
                      <td>
                        <PersonAvatar
                          name={shown(person)}
                          color={person.color}
                          photo={person.photo_sha256 ? photoUrl(person.photo_sha256) : undefined}
                          size={32}
                          decorative
                        />
                        {shown(person)}
                      </td>
                      <td>{user.login}</td>
                      <td>
                        {user.role ? (
                          <LarChip tone={user.role === 'admin' ? 'action' : 'info'}>{ROLES[user.role]}</LarChip>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <LarChip>{user.active ? 'Ativo' : 'Desativado'}</LarChip>
                      </td>
                      <td>
                        <AccessActions
                          me={me}
                          person={person}
                          user={user}
                          onChanged={() => void load()}
                          onSelfChanged={onSelfChanged}
                          onExpired={onExpired}
                        />
                      </td>
                    </tr>
                  )
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
