import { useCallback, useEffect, useState } from 'react';
import { ACTIVITY_KEY, getHello, getSession, IDLE_MS, lastCall, logout } from './api';
import type { Me } from './api';
import { LarButton, Notice } from './components';
import { EXPIRED, OFFLINE } from './messages';
import { ChangePasswordScreen, Frame, HomeScreen, LoginScreen } from './screens';

type State =
  | { screen: 'loading' }
  | { screen: 'offline' }
  | { screen: 'login'; notice: string }
  | { screen: 'in'; me: Me };

// Folga para o servidor já considerar a sessão parada quando a web perguntar.
const MARGIN_MS = 5_000;

export function App() {
  const [homeName, setHomeName] = useState('');
  const [state, setState] = useState<State>({ screen: 'loading' });
  const [error, setError] = useState('');

  const expired = useCallback(() => setState({ screen: 'login', notice: EXPIRED }), []);

  const load = useCallback(async () => {
    try {
      const result = await getSession();
      if (result.data) setState({ screen: 'in', me: result.data });
      else setState({ screen: 'login', notice: result.error.error === 'session_expired' ? EXPIRED : '' });
    } catch {
      setState({ screen: 'offline' });
    }
  }, []);

  useEffect(() => {
    void load();
    getHello()
      .then((hello) => setHomeName(hello.home_name))
      .catch(() => {});
  }, [load]);

  const signedIn = state.screen === 'in';

  // Volta sozinha para Entrar quando a sessão fecha. Nada de perguntar de tempos em tempos:
  // cada pergunta renovaria a sessão e ela nunca fecharia.
  useEffect(() => {
    if (!signedIn) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const schedule = (delay: number) => {
      timer = setTimeout(check, delay);
    };
    async function check() {
      const remaining = lastCall() + IDLE_MS + MARGIN_MS - Date.now();
      // Outra aba usou a sessão há pouco: espera, sem perguntar.
      if (remaining > 0) return schedule(remaining);
      try {
        const result = await getSession();
        if (stopped) return;
        if (result.data) schedule(IDLE_MS + MARGIN_MS);
        else expired();
      } catch {
        if (!stopped) schedule(IDLE_MS + MARGIN_MS);
      }
    }
    // Outra aba saiu, ou viu a sessão fechar.
    async function onStorage(event: StorageEvent) {
      if (event.key !== ACTIVITY_KEY || event.newValue !== null) return;
      try {
        const result = await getSession();
        if (stopped || result.data) return;
        setState({ screen: 'login', notice: result.error.error === 'session_expired' ? EXPIRED : '' });
      } catch {
        // Sem conexão: o temporizador tenta de novo.
      }
    }
    window.addEventListener('storage', onStorage);
    schedule(IDLE_MS + MARGIN_MS);
    return () => {
      window.removeEventListener('storage', onStorage);
      stopped = true;
      clearTimeout(timer);
    };
  }, [signedIn, expired]);

  async function leave() {
    setError('');
    try {
      await logout();
      setState({ screen: 'login', notice: '' });
    } catch {
      setError(OFFLINE);
    }
  }

  switch (state.screen) {
    case 'loading':
      return null;
    case 'offline':
      return (
        <Frame homeName={homeName}>
          <h1 className="m-0 font-display text-headline-md text-on-surface">Sem conexão com a casa</h1>
          <Notice kind="error">{OFFLINE}</Notice>
          <LarButton onClick={() => void load()}>Tentar de novo</LarButton>
        </Frame>
      );
    case 'login':
      return (
        <LoginScreen homeName={homeName} notice={state.notice} onEnter={(me) => setState({ screen: 'in', me })} />
      );
    case 'in':
      return state.me.must_change_password ? (
        <ChangePasswordScreen
          homeName={homeName}
          me={state.me}
          leaveError={error}
          onDone={() => void load()}
          onLogout={() => void leave()}
          onExpired={expired}
        />
      ) : (
        <HomeScreen
          me={state.me}
          error={error}
          onLogout={() => void leave()}
          onExpired={expired}
          onSelfChanged={() => void load()}
        />
      );
  }
}
