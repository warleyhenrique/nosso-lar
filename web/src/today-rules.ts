// Regras de docs/modulos/hoje.md, as mesmas do app (TodayRules.kt). A tela só desenha o que sai daqui.
import type {
  Event,
  EventException,
  FamilyDocument,
  DocumentType,
  Group,
  List,
  ListItem,
  Person,
  Reminder,
  ReminderAck,
  ServerAlert,
  Task,
  TaskCompletion,
  User,
} from './api';
import { agendaDays } from './agenda-rules';
import type { AgendaItem, Birthday } from './agenda-rules';
import { documentName, expiring, expiringText } from './document-rules';
import { shownName } from './people';
import { listing } from './reminder-rules';
import type { Line } from './reminder-rules';
import { currentTasks, homeToday, orderTasks } from './task-rules';

/** Quantas linhas um cartão mostra antes de "Ver tudo". */
export const CARD_LINES = 3;

export type TodayData = {
  userId: string;
  users: User[];
  people: Person[];
  groups: Group[];
  events: Event[];
  exceptions: EventException[];
  tasks: Task[];
  completions: TaskCompletion[];
  reminders: Reminder[];
  acks: ReminderAck[];
  documents: FamilyDocument[];
  documentTypes: DocumentType[];
  lists: List[];
  /** Os itens das listas de compras. */
  items: Map<string, ListItem[]>;
};

/** Uma linha de Avisos: um documento vencendo ou uma tarefa atrasada. */
export type Alert = { kind: 'expiring'; documentId: string; text: string } | { kind: 'late'; task: Task };

export type ShoppingLine = { listId: string; text: string };

export type Today = {
  alerts: Alert[];
  birthdays: Birthday[];
  events: AgendaItem[];
  /** As de prazo hoje, ainda abertas, na ordem de quem faz. */
  tasks: Task[];
  reminders: Line[];
  shopping: ShoppingLine[];
};

export const nothing = (today: Today): boolean => Object.values(today).every((lines) => !lines.length);

const FEMININE = ['cnh', 'carteirinha', 'carteira', 'certidão'];

function yours(name: string): string {
  const first = name.split(' ')[0]!.toLowerCase();
  return FEMININE.includes(first) || first.endsWith('a') ? `Sua ${name}` : `Seu ${name}`;
}

function expiringAlert(document: FamilyDocument, data: TodayData, me: string | undefined, today: string): Alert {
  const name = documentName(document, data.documentTypes);
  const owner = data.people.find((person) => person.id === document.person_id);
  const subject = document.person_id === me ? yours(name) : owner ? `${name} de ${shownName(owner)}` : name;
  const days = Math.round((Date.parse(document.expires_on!) - Date.parse(today)) / 86_400_000);
  const rest = days < 0 ? 'venceu' : expiringText(days);
  return { kind: 'expiring', documentId: document.id, text: `${subject} ${rest}` };
}

export function todayOf(data: TodayData, now: Date, zone: string, onlyMine: boolean): Today {
  const today = homeToday(now);
  const me = data.users.find((user) => user.id === data.userId)?.person_id;
  const myGroups = new Set(
    data.groups.filter((group) => me && group.member_person_ids?.includes(me)).map((group) => group.id),
  );
  const myTask = (task: Task) =>
    !onlyMine || (!!me && task.assignee_person_id === me) || myGroups.has(task.assignee_group_id ?? '');
  // Sem participantes é da família toda, e a família sou eu também (agenda.md).
  const myEvent = (event: Event) =>
    !onlyMine ||
    (!event.participant_ids?.length && !event.group_ids?.length) ||
    (!!me && !!event.participant_ids?.includes(me)) ||
    !!event.group_ids?.some((id) => myGroups.has(id));

  const open = orderTasks(
    currentTasks(data.tasks, data.completions).filter((task) => !task.done_at && myTask(task)),
  );

  const warned = new Set(
    data.reminders
      .filter((one) => one.origin === 'expiry' && one.recipient_user_ids.includes(data.userId))
      .map((one) => one.linked_id),
  );
  const papers = expiring(data.documents, data.documentTypes, today)
    .filter((document) => warned.has(document.id))
    .map((document) => expiringAlert(document, data, me, today));
  const late: Alert[] = open
    .filter((task) => task.due_date && task.due_date < today)
    .map((task) => ({ kind: 'late', task }));

  const day = agendaDays(data.events, data.exceptions, today, today, zone, undefined, data.people)[0]!;

  // Sem dono, por último.
  const owner = (task: Task): string => {
    const person = data.people.find((one) => one.id === task.assignee_person_id);
    const group = data.groups.find((one) => one.id === task.assignee_group_id);
    return (person ? shownName(person) : group?.name)?.toLowerCase() ?? '￿';
  };

  // Só o que ainda vai tocar para mim, nos dois filtros.
  const reminders = listing(data, data.userId, now, zone, true).today.filter(
    (line) => !line.status && Date.parse(line.at) >= now.getTime(),
  );

  const shopping = data.lists
    .filter((list) => list.kind === 'shopping' && !list.archived)
    .sort((a, b) => a.position - b.position)
    .flatMap((list): ShoppingLine[] => {
      const count = (data.items.get(list.id) ?? []).filter((item) => !item.checked).length;
      return count ? [{ listId: list.id, text: `${list.name}: ${count} ${count === 1 ? 'item' : 'itens'}` }] : [];
    });

  return {
    alerts: [...papers, ...late],
    birthdays: day.birthdays.filter((one) => !onlyMine || one.person.id === me),
    events: day.items.filter((one) => myEvent(one.event)),
    // A ordenação é estável: dentro de cada um, vale a ordem pela hora.
    tasks: open
      .filter((task) => task.due_date === today)
      .sort((a, b) => owner(a).localeCompare(owner(b), 'pt-BR')),
    reminders,
    shopping,
  };
}

const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' });

/** 0 de manhã (05–11), 1 à tarde (12–17), 2 à noite. */
function period(now: Date): 0 | 1 | 2 {
  const hour = Number(HOUR.format(now));
  return hour >= 5 && hour < 12 ? 0 : hour >= 12 && hour < 18 ? 1 : 2;
}

export function greeting(now: Date, name: string | undefined): string {
  const word = ['Bom dia', 'Boa tarde', 'Boa noite'][period(now)]!;
  return name ? `${word}, ${name}` : word;
}

const LONG = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** "Quinta, 10 de junho". */
export function longDate(now: Date): string {
  const text = LONG.format(now).replace('-feira', '');
  return text[0]!.toUpperCase() + text.slice(1);
}

export const nothingToday = (now: Date): string =>
  `Nada para hoje. Aproveite ${['a manhã', 'a tarde', 'a noite'][period(now)]}.`;

/** `undefined` no aviso que este site ainda não conhece. */
export function adminText(alert: ServerAlert): string | undefined {
  switch (alert.kind as string) {
    case 'status_missing':
      return 'Não encontrei a situação do backup. Confira o serviço de backup no servidor.';
    case 'backup_failed':
      return 'O backup de hoje falhou';
    case 'backup_stale': {
      const day = alert.since ? homeToday(new Date(alert.since)) : '';
      return day ? `O backup não roda desde ${day.slice(8)}/${day.slice(5, 7)}` : 'O backup está parado';
    }
    case 'b2_over_limit':
      return 'O backup no B2 passou de 10 GB';
    case 'hd_stale':
      return `O HD do backup está sem cópia há ${alert.days} dias`;
    case 'hd_never':
      return 'O HD do backup ainda não recebeu nenhuma cópia';
    case 'disk_high':
      return `Disco do servidor em ${alert.pct}%`;
    case 'restore_test_late':
      return 'O teste de restauração está atrasado';
    default:
      return undefined;
  }
}
