import type { FormEvent, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { AccessScreen } from './access';
import { changePassword, login } from './api';
import type { Me } from './api';
import { LarButton, LarTextField, Notice, Segmented } from './components';
import { DevicesScreen } from './devices';
import { LISTS_PATH, ListsScreen } from './lists';
import { BrandMark } from './icons';
import { PrintList } from './list-print';
import { errorMessage, MISMATCH, OFFLINE } from './messages';
import { PeopleSection } from './people';
import { PageHeader, Shell } from './shell';

/** Moldura das telas de entrada: a casa de um lado, o formulário do outro (quadro "Entrar"). */
function Frame({ homeName, children }: { homeName: string; children: ReactNode }) {
  return (
    <div className="entry">
      <aside className="entry__brand">
        <span className="entry__signature">
          <BrandMark size={44} />
          Nosso Lar
        </span>
        <div>
          <p className="entry__headline">A casa toda num lugar só.</p>
          <p>Documentos, agenda, listas e a saúde da família, guardados no servidor de casa.</p>
        </div>
        <p className="entry__home">{homeName}</p>
      </aside>
      <main className="entry__main">{children}</main>
    </div>
  );
}

export function LoginScreen({
  homeName,
  notice,
  onEnter,
}: {
  homeName: string;
  notice: string;
  onEnter: (me: Me) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await login({
        login: String(form.get('login')),
        password: String(form.get('password')),
        remember: form.get('remember') === 'on',
      });
      if (result.data) onEnter(result.data);
      else setError(errorMessage(result.error));
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame homeName={homeName}>
      <h1>Quem está entrando?</h1>
      {notice && !error && <Notice kind="info">{notice}</Notice>}
      <form onSubmit={submit}>
        <LarTextField
          label="Login"
          name="login"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          required
          autoFocus
        />
        <LarTextField label="Senha" name="password" type="password" autoComplete="current-password" required />
        <label className="entry__remember">
          <input type="checkbox" name="remember" />
          Lembrar neste computador por 30 dias
        </label>
        {error && <Notice kind="error">{error}</Notice>}
        <LarButton type="submit" disabled={busy}>
          Entrar
        </LarButton>
      </form>
      <p className="entry__support">Esqueceu a senha? Peça a quem administra a casa.</p>
      <p className="entry__support">Sem marcar a caixa, a sessão fecha depois de 15 minutos parada.</p>
    </Frame>
  );
}

export function ChangePasswordScreen({
  homeName,
  me,
  leaveError,
  onDone,
  onLogout,
  onExpired,
}: {
  homeName: string;
  me: Me;
  leaveError: string;
  onDone: () => void;
  onLogout: () => void;
  onExpired: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== String(form.get('repeat'))) return setError(MISMATCH);
    setBusy(true);
    setError('');
    try {
      const problem = await changePassword(password);
      if (!problem) onDone();
      else if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame homeName={homeName}>
      <h1>Crie sua senha</h1>
      <p>
        {me.name}, a senha que você recebeu vale só para entrar a primeira vez. Escolha uma sua, com pelo menos 10
        caracteres.
      </p>
      <form onSubmit={submit}>
        {/* Ajuda o gerenciador de senhas do navegador a guardar no login certo. */}
        <input type="text" name="username" autoComplete="username" value={me.login} readOnly hidden />
        <LarTextField label="Nova senha" name="password" type="password" autoComplete="new-password" required />
        <LarTextField label="Repetir a nova senha" name="repeat" type="password" autoComplete="new-password" required />
        {(error || leaveError) && <Notice kind="error">{error || leaveError}</Notice>}
        <LarButton type="submit" disabled={busy}>
          Salvar senha
        </LarButton>
        <LarButton variant="ghost" onClick={onLogout}>
          Sair
        </LarButton>
      </form>
    </Frame>
  );
}

const DEVICES_PATH = '/familia/celulares';
const PRINT_PATH = /^\/listas\/([0-9a-fA-F-]+)\/imprimir$/;
const TABS = ['Pessoas', 'Acesso', 'Celulares'] as const;
type Tab = (typeof TABS)[number];

// O início ainda não tem tela própria (o Hoje é a F1.7): quem chega vai para Listas.
// Feito na leitura do endereço, e não num efeito, para não desfazer um clique que chegue antes dele.
function currentPath(): string {
  const path = window.location.pathname;
  if (path === LISTS_PATH || path === DEVICES_PATH || PRINT_PATH.test(path)) return path;
  window.history.replaceState(null, '', LISTS_PATH);
  return LISTS_PATH;
}

export function HomeScreen({
  me,
  error,
  onLogout,
  onExpired,
  onSelfChanged,
}: {
  me: Me;
  error: string;
  onLogout: () => void;
  onExpired: () => void;
  onSelfChanged: () => void;
}) {
  const [tab, setTab] = useState<Tab>('Pessoas');
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const back = () => setPath(currentPath());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  function navigate(to: string) {
    window.history.pushState(null, '', to);
    setPath(to);
  }

  const printing = PRINT_PATH.exec(path)?.[1];
  const family = path === DEVICES_PATH;

  // Sem o menu: só o que vai para o papel.
  if (printing) return <PrintList listId={printing} onExpired={onExpired} />;

  return (
    <Shell
      me={me}
      items={[
        { to: LISTS_PATH, label: 'Listas', icon: 'lists', current: !family },
        { to: DEVICES_PATH, label: 'Família', icon: 'family', current: family, group: 'Casa' },
      ]}
      onNavigate={navigate}
      onLogout={onLogout}
    >
      {error && <Notice kind="error">{error}</Notice>}
      {!family ? (
        <ListsScreen onExpired={onExpired} />
      ) : (
        <>
          <PageHeader
            overline="Pessoas, papéis e responsáveis"
            title="Família"
            actions={
              me.role === 'admin' && (
                <Segmented
                  label="Partes da Família"
                  options={TABS.map((name) => ({ value: name, label: name }))}
                  value={tab}
                  onChange={setTab}
                />
              )
            }
          />
          {me.role !== 'admin' ? (
            <>
              <PeopleSection me={me} onExpired={onExpired} />
              <DevicesScreen me={me} onExpired={onExpired} />
            </>
          ) : tab === 'Pessoas' ? (
            <PeopleSection me={me} onExpired={onExpired} onSelfChanged={onSelfChanged} />
          ) : tab === 'Acesso' ? (
            <AccessScreen me={me} onSelfChanged={onSelfChanged} onExpired={onExpired} />
          ) : (
            <DevicesScreen me={me} onExpired={onExpired} />
          )}
        </>
      )}
    </Shell>
  );
}
