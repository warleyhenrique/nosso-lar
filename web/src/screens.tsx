import type { FormEvent, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { changePassword, login } from './api';
import type { Me, SearchResult } from './api';
import { AGENDA_PATH, AgendaScreen } from './agenda';
import { CommandPalette, LarButton, LarCard, LarCheckbox, LarTextField, Notice } from './components';
import { DOCUMENTS_PATH, DocumentsScreen } from './documents';
import { HEALTH_PATH, HealthScreen } from './health';
import type { VisitTarget } from './visit-rules';
import type { TaskDraft } from './task-rules';
import { PrintCard, PrintVaccines } from './health-print';
import { LISTS_PATH, ListsScreen } from './lists';
import { BrandMark } from './icons';
import { PrintList } from './list-print';
import { errorMessage, MISMATCH, OFFLINE } from './messages';
import { PeopleSection } from './people';
import { REMINDERS_PATH, RemindersScreen } from './reminders';
import { SETTINGS_PATH, SettingsScreen } from './settings';
import { targetOf } from './search-rules';
import { wallOf } from './recurrence';
import { Shell } from './shell';
import { TASKS_PATH, TasksScreen } from './tasks';
import { TodayScreen } from './today';
import type { AddKind, TodayLinks } from './today';

/** Moldura das telas de entrada: um cartão no meio, com a marca e o nome da casa (quadro "Entrar"). */
export function Frame({ homeName, children }: { homeName: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-on-surface">
      <main className="flex w-full max-w-md flex-col gap-6">
        <LarCard padding="lg">
          <div className="flex flex-col gap-6">
            <header className="flex items-center gap-3">
              <BrandMark />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-display text-title-md text-on-surface">Nosso Lar</span>
                <span className="truncate text-body-sm text-on-surface-variant">{homeName || 'Servidor da casa'}</span>
              </div>
            </header>
            {children}
          </div>
        </LarCard>
        <p className="m-0 text-center text-body-sm text-on-surface-variant">
          Acesso exclusivo da família, guardado no servidor de casa.
        </p>
      </main>
    </div>
  );
}

const TITLE = 'm-0 font-display text-headline-md text-on-surface';
const FORM = 'flex flex-col gap-4';
const SUPPORT = 'm-0 text-body-sm text-on-surface-variant';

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
      <h1 className={TITLE}>Quem está entrando?</h1>
      {notice && !error && <Notice kind="info">{notice}</Notice>}
      <form onSubmit={submit} className={FORM}>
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
        <LarCheckbox name="remember" label="Lembrar neste computador por 30 dias" />
        {error && <Notice kind="error">{error}</Notice>}
        <LarButton type="submit" disabled={busy}>
          Entrar
        </LarButton>
      </form>
      <div className="flex flex-col gap-1">
        <p className={SUPPORT}>Esqueceu a senha? Peça a quem administra a casa.</p>
        <p className={SUPPORT}>Sem marcar a caixa, a sessão fecha depois de 15 minutos parada.</p>
      </div>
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
      <h1 className={TITLE}>Crie sua senha</h1>
      <p className="m-0 text-body-md text-on-surface-variant">
        {me.name}, a senha que você recebeu vale só para entrar a primeira vez. Escolha uma sua, com pelo menos 10
        caracteres.
      </p>
      <form onSubmit={submit} className={FORM}>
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

const TODAY_PATH = '/';
const DEVICES_PATH = '/familia/celulares';
/** Hoje, no fuso deste navegador. */
const todayKey = () => wallOf(new Date().toISOString(), Intl.DateTimeFormat().resolvedOptions().timeZone).date;

const PRINT_PATH = /^\/listas\/([0-9a-fA-F-]+)\/imprimir$/;
const PRINT_CARD_PATH = /^\/saude\/([0-9a-fA-F-]+)\/ficha\/imprimir$/;
const PRINT_VACCINES_PATH = /^\/saude\/([0-9a-fA-F-]+)\/vacinas\/imprimir$/;

// Um endereço desconhecido vai para o Hoje.
// Feito na leitura do endereço, e não num efeito, para não desfazer um clique que chegue antes dele.
function currentPath(): string {
  const path = window.location.pathname;
  if (path === TODAY_PATH || path === AGENDA_PATH || path === LISTS_PATH || path === TASKS_PATH || path === DEVICES_PATH || path === REMINDERS_PATH || path === DOCUMENTS_PATH || path === HEALTH_PATH || path === SETTINGS_PATH || PRINT_PATH.test(path) || PRINT_CARD_PATH.test(path) || PRINT_VACCINES_PATH.test(path)) return path;
  window.history.replaceState(null, '', TODAY_PATH);
  return TODAY_PATH;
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
  const [path, setPath] = useState(currentPath);
  /** A tarefa que a Agenda pediu para abrir em Tarefas. */
  const [taskId, setTaskId] = useState('');
  const [openEvent, setOpenEvent] = useState<{ eventId: string; date: string }>();
  /** O documento que Lembretes pediu para abrir. */
  const [documentId, setDocumentId] = useState('');
  /** A lista que o Hoje pediu para abrir. */
  const [listId, setListId] = useState('');
  /** O formulário novo que o "Adicionar" do Hoje pediu. */
  const [creating, setCreating] = useState<AddKind>();
  /** A tarefa que um aviso do Hoje pediu, já preenchida. */
  const [taskPrefill, setTaskPrefill] = useState<TaskDraft>();
  /** A Busca em tudo (Ctrl K) aberta. */
  const [searching, setSearching] = useState(false);
  /** O lembrete e a pessoa que a busca pediu para abrir. */
  const [reminderId, setReminderId] = useState('');
  const [personId, setPersonId] = useState('');
  /** Sobe a cada escolha da busca: a tela de destino recomeça já no item. */
  const [opened, setOpened] = useState(0);
  /** A consulta ou o exame que a Agenda pediu para abrir em Saúde. */
  const [visit, setVisit] = useState<VisitTarget | null>(null);
  useEffect(() => {
    const back = () => {
      setReminderId('');
      setPersonId('');
      setTaskId('');
      setOpenEvent(undefined);
      setDocumentId('');
      setListId('');
      setCreating(undefined);
      setTaskPrefill(undefined);
      setPath(currentPath());
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  // Ctrl K (Cmd K no Mac) abre a busca, menos com outra janela aberta ou no papel.
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || (event.key.toLowerCase() !== 'k' && event.code !== 'KeyK')) return;
      if ([PRINT_PATH, PRINT_CARD_PATH, PRINT_VACCINES_PATH].some((one) => one.test(window.location.pathname))) return;
      event.preventDefault();
      if (!document.querySelector('dialog[open]')) setSearching(true);
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);

  function navigate(to: string) {
    setReminderId('');
    setPersonId('');
    setTaskId('');
    setOpenEvent(undefined);
    setDocumentId('');
    setListId('');
    setCreating(undefined);
    setTaskPrefill(undefined);
    window.history.pushState(null, '', to);
    setPath(to);
  }

  const printing = PRINT_PATH.exec(path)?.[1];
  const printingCard = PRINT_CARD_PATH.exec(path)?.[1];
  const printingVaccines = PRINT_VACCINES_PATH.exec(path)?.[1];
  const family = path === DEVICES_PATH;
  const tasks = path === TASKS_PATH;
  const agenda = path === AGENDA_PATH;
  const reminders = path === REMINDERS_PATH;
  const documents = path === DOCUMENTS_PATH;
  const health = path === HEALTH_PATH;
  // Saído de Saúde, o pedido da Agenda se gasta: a próxima ida pelo menu abre a tela limpa.
  useEffect(() => {
    if (!health) setVisit(null);
  }, [health]);
  const today = path === TODAY_PATH;
  const settings = path === SETTINGS_PATH;
  const title = today
    ? 'Hoje'
    : settings
    ? 'Ajustes'
    : family
    ? 'Família'
    : tasks
      ? 'Tarefas'
      : agenda
        ? 'Agenda'
        : reminders
          ? 'Lembretes'
          : documents
            ? 'Documentos'
            : health
              ? 'Saúde'
              : 'Listas';

  // Trocou de página: o foco vai ao título, e o leitor de tela anuncia onde está.
  const previous = useRef(title);
  useEffect(() => {
    if (previous.current === title) return;
    previous.current = title;
    if (printing || printingCard || printingVaccines) return;
    // Uma tela que já abriu um campo (atalho "adicionar", busca) fica com o foco nele.
    const main = document.querySelector<HTMLElement>('main');
    if (main && main.contains(document.activeElement) && document.activeElement !== main) return;
    main?.querySelector<HTMLElement>('h1')?.focus();
  }, [title, printing, printingCard, printingVaccines]);

  // A aba do navegador diz onde se está.
  useLayoutEffect(() => {
    // No papel o título pode sair no cabeçalho: fica só o nome da casa.
    if (printing || printingCard || printingVaccines) return;
    document.title = `${title} · Nosso Lar`;
    return () => {
      document.title = 'Nosso Lar';
    };
  }, [title, printing, printingCard, printingVaccines]);

  // Sem o menu: só o que vai para o papel.
  if (printing) return <PrintList listId={printing} onExpired={onExpired} />;
  if (printingCard) return <PrintCard personId={printingCard} onExpired={onExpired} />;
  if (printingVaccines) return <PrintVaccines personId={printingVaccines} onExpired={onExpired} />;

  /** De um evento de consulta ou exame da agenda para o registro, em Saúde. */
  const openVisitIn = (target: VisitTarget) => {
    navigate(HEALTH_PATH);
    setVisit(target);
    setOpened((count) => count + 1);
  };
  const openEventIn = (eventId?: string, date?: string) => {
    navigate(AGENDA_PATH);
    // Só com a data, a Agenda abre naquele dia.
    if (eventId || date) setOpenEvent({ eventId: eventId ?? '', date: date ?? '' });
  };
  const openTaskIn = (id?: string) => {
    navigate(TASKS_PATH);
    setTaskId(id ?? '');
  };
  const openDocumentIn = (id?: string) => {
    navigate(DOCUMENTS_PATH);
    setDocumentId(id ?? '');
  };
  const openListIn = (id?: string) => {
    navigate(LISTS_PATH);
    setListId(id ?? '');
  };
  function chosen(result: SearchResult) {
    setSearching(false);
    const target = targetOf(result, todayKey());
    setOpened((count) => count + 1);
    if (target.to === 'agenda') openEventIn(target.id, target.date);
    else if (target.to === 'tasks') openTaskIn(target.id);
    else if (target.to === 'documents') openDocumentIn(target.id);
    else if (target.to === 'lists') openListIn(target.id);
    else if (target.to === 'reminders') {
      navigate(REMINDERS_PATH);
      setReminderId(target.id);
    } else {
      navigate(DEVICES_PATH);
      setPersonId(target.id);
    }
  }
  const links: TodayLinks = {
    agenda: openEventIn,
    tasks: openTaskIn,
    reminders: () => navigate(REMINDERS_PATH),
    lists: openListIn,
    documents: openDocumentIn,
    vaccine: openVisitIn,
    health: () => navigate(HEALTH_PATH),
    taskFrom: (prefill) => {
      navigate(TASKS_PATH);
      setTaskPrefill(prefill);
      setCreating('task');
    },
    add: (kind, shoppingListId) => {
      const to = {
        event: AGENDA_PATH,
        task: TASKS_PATH,
        reminder: REMINDERS_PATH,
        item: LISTS_PATH,
        document: DOCUMENTS_PATH,
      }[kind];
      navigate(to);
      setListId(shoppingListId ?? '');
      // Sem lista de compras, abre Listas sem pôr o foco numa lista de outro tipo.
      setCreating(kind === 'item' && !shoppingListId ? undefined : kind);
    },
  };

  return (
    <Shell
      me={me}
      items={[
        { to: TODAY_PATH, label: 'Hoje', icon: 'today', current: today },
        { to: AGENDA_PATH, label: 'Agenda', icon: 'agenda', current: agenda },
        { to: LISTS_PATH, label: 'Listas', icon: 'lists', current: path === LISTS_PATH },
        { to: TASKS_PATH, label: 'Tarefas', icon: 'tasks', current: tasks },
        { to: REMINDERS_PATH, label: 'Lembretes', icon: 'reminder', current: reminders },
        { to: DEVICES_PATH, label: 'Família', icon: 'family', current: family },
        { to: DOCUMENTS_PATH, label: 'Documentos', icon: 'document', current: documents },
        { to: HEALTH_PATH, label: 'Saúde', icon: 'health', current: health },
        { to: SETTINGS_PATH, label: 'Ajustes', icon: 'settings', current: settings },
      ]}
      onNavigate={navigate}
      onLogout={onLogout}
      onSearch={() => setSearching(true)}
    >
      <CommandPalette open={searching} onClose={() => setSearching(false)} onOpen={chosen} onExpired={onExpired} />
      {error && <Notice kind="error">{error}</Notice>}
      {today ? (
        <TodayScreen me={me} onExpired={onExpired} links={links} />
      ) : settings ? (
        <SettingsScreen me={me} onExpired={onExpired} />
      ) : family ? (
        <PeopleSection key={opened} me={me} onExpired={onExpired} onSelfChanged={onSelfChanged} openId={personId} />
      ) : tasks ? (
        <TasksScreen
          key={opened}
          me={me}
          onExpired={onExpired}
          taskId={taskId}
          startNew={creating === 'task'}
          prefill={creating === 'task' ? taskPrefill : undefined}
        />
      ) : reminders ? (
        <RemindersScreen
          key={opened}
          openId={reminderId}
          me={me}
          onExpired={onExpired}
          startNew={creating === 'reminder'}
          onOpenAgenda={openEventIn}
          onOpenTask={openTaskIn}
          onOpenDocument={openDocumentIn}
          onOpenVisit={openVisitIn}
        />
      ) : health ? (
        <HealthScreen key={opened} me={me.user_id} onExpired={onExpired} openVisit={visit ?? undefined} />
      ) : documents ? (
        <DocumentsScreen key={opened} me={me} onExpired={onExpired} openId={documentId} startNew={creating === 'document'} />
      ) : agenda ? (
        <AgendaScreen
          key={opened}
          openEvent={openEvent}
          startNew={creating === 'event'}
          me={me}
          onExpired={onExpired}
          onOpenTask={openTaskIn}
          onOpenVisit={openVisitIn}
        />
      ) : (
        <ListsScreen key={opened} onExpired={onExpired} openId={listId} startItem={creating === 'item'} />
      )}
    </Shell>
  );
}
