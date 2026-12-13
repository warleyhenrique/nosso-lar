// Regras de docs/modulos/hoje.md, as mesmas do app (TodayRules.kt). A tela só desenha o que sai daqui.
import type {
  Event,
  EventException,
  FamilyDocument,
  DocumentType,
  Dose,
  Exam,
  Group,
  List,
  Medication,
  Tag,
  ListItem,
  Person,
  Reminder,
  ReminderAck,
  ServerAlert,
  Task,
  Vaccination,
  TaskCompletion,
  User,
} from './api';
import { agendaDays, dayTitle, daysOf } from './agenda-rules';
import type { AgendaItem, Birthday } from './agenda-rules';
import { documentName, expiring, expiringText, peopleText } from './document-rules';
import { shownName } from './people';
import { listing } from './reminder-rules';
import type { Line } from './reminder-rules';
import { canMark, doseState, medicationMoments, medicationTitle } from './medication-rules';
import type { DoseState } from './medication-rules';
import { addDays } from './recurrence';
import { allDoneToday, currentTasks, draftOf, homeToday, orderTasks } from './task-rules';
import type { TaskDraft } from './task-rules';
import { isChildAge } from './health-rules';
import { pendingDate } from './vaccine-rules';
import { requestedDays } from './visit-rules';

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
  /** A saúde das pessoas que quem olha vê (`canSeeHealth`); vazio com a trava vencida. */
  vaccinations?: Vaccination[];
  exams?: Exam[];
  medications?: Medication[];
  doses?: Dose[];
  tags?: Tag[];
  lists: List[];
  /** Os itens das listas de compras. */
  items: Map<string, ListItem[]>;
};

/** Vacina atrasada ou exame pedido há mais de 30 dias. `taskId` é a tarefa aberta já criada dele. */
export type HealthNotice = {
  kind: 'vaccination' | 'exam';
  personId: string;
  sourceId: string;
  /** O nome da vacina ou do exame. */
  item: string;
  text: string;
  taskId?: string;
};

/** Uma linha de Avisos: um documento vencendo, um aviso de saúde ou uma tarefa atrasada. */
export type Alert =
  | { kind: 'expiring'; documentId: string; text: string }
  | HealthNotice
  | { kind: 'late'; task: Task };

/** Uma dose de hoje no cartão "Remédios de hoje". */
export type DoseLine = {
  medicationId: string;
  personId: string;
  /** A hora da casa, que é a chave da dose. */
  key: string;
  title: string;
  person: string;
  state: DoseState;
  taken: Dose[];
  /** "Tomei" e "Não tomou" a partir de 30 min antes. */
  markable: boolean;
};

export type ShoppingLine = { listId: string; text: string };

/** Quantos dias à frente "Próximos dias" e "Próximas tarefas" olham. */
export const COMING_DAYS = 7;

/** Uma linha de Próximos dias. `until` é o último dia do que dura mais de um. */
export type Coming =
  | { kind: 'birthday'; date: string; birthday: Birthday }
  | { kind: 'event'; date: string; item: AgendaItem; until?: string };

export type Today = {
  alerts: Alert[];
  birthdays: Birthday[];
  events: AgendaItem[];
  /** As de prazo hoje, ainda abertas, na ordem de quem faz. */
  tasks: Task[];
  /** Nada esperando e algo feito hoje: o cartão sem linhas diz "Tudo feito por hoje.". */
  allDone: boolean;
  /** As que dá para adiantar: dos próximos dias, sem repetição. */
  nextTasks: Task[];
  reminders: Line[];
  shopping: ShoppingLine[];
  /** As doses de hoje, a partir da primeira em aberto ou esquecida. */
  doses: DoseLine[];
  /** De amanhã até daqui a 7 dias. */
  coming: Coming[];
};

const FEMININE = ['cnh', 'carteirinha', 'carteira', 'certidão'];

function yours(name: string): string {
  const first = name.split(' ')[0]!.toLowerCase();
  return FEMININE.includes(first) || first.endsWith('a') ? `Sua ${name}` : `Seu ${name}`;
}

function expiringAlert(document: FamilyDocument, data: TodayData, me: string | undefined, today: string): Alert {
  const name = documentName(document, data.documentTypes);
  const owners = document.person_ids.flatMap((id) => data.people.find((person) => person.id === id) ?? []);
  // "Sua CNH" só quando o documento é só meu; dividido, "Contrato de Ana e Bruno".
  const only = document.person_ids.length === 1 && document.person_ids[0] === me;
  const subject = only ? yours(name) : owners.length ? `${name} de ${peopleText(owners.map(shownName))}` : name;
  const days = Math.round((Date.parse(document.expires_on!) - Date.parse(today)) / 86_400_000);
  const rest = days < 0 ? 'venceu' : expiringText(days);
  return { kind: 'expiring', documentId: document.id, text: `${subject} ${rest}` };
}

/** As doses de hoje, em ordem de hora. Ignora "Só eu": esconder a dose de uma criança é perigoso. */
export function doseLines(data: TodayData, now: Date, zone: string): DoseLine[] {
  const today = homeToday(now);
  const doses = data.doses ?? [];
  const lines = (data.medications ?? []).flatMap((medication): DoseLine[] => {
    const person = data.people.find((one) => one.id === medication.person_id);
    if (!person) return [];
    const reminder = data.reminders.find(
      (one) => one.origin === 'medication' && one.linked_id === medication.id,
    );
    return medicationMoments(medication, now.toISOString(), now.toISOString(), zone)
      .filter((moment) => moment.date === today)
      .map((moment) => {
        const { state, taken } = doseState(doses, data.acks, medication.id, reminder?.id, moment.key, now);
        return {
          medicationId: medication.id,
          personId: person.id,
          key: moment.key,
          title: medicationTitle(medication),
          person: shownName(person),
          state,
          taken,
          markable: (state === 'open' || state === 'missed') && canMark(moment.key, now),
        };
      });
  });
  lines.sort((a, b) => a.key.localeCompare(b.key) || a.person.localeCompare(b.person, 'pt-BR'));
  const first = lines.findIndex((line) => line.state === 'open' || line.state === 'missed');
  return first < 0 ? lines.slice(-CARD_LINES) : lines.slice(first);
}

/** Os avisos de saúde, calculados do que quem olha já pode ver. */
export function healthNotices(data: TodayData, now: Date): HealthNotice[] {
  const today = homeToday(now);
  const name = (id: string) => data.people.find((one) => one.id === id);
  const open = (id: string) => data.tasks.find((task) => !task.done_at && task.source_id === id)?.id;
  const vaccinations = data.vaccinations ?? [];
  // Uma linha por vacina de cada pessoa: a dose pendente mais antiga já vencida.
  const late = new Map<string, { dose: Vaccination; date: string }>();
  for (const dose of vaccinations) {
    const date = pendingDate(dose, vaccinations);
    if (!date || date >= today) continue;
    const key = `${dose.person_id}:${dose.vaccine.toLowerCase()}`;
    const current = late.get(key);
    if (!current || date < current.date) late.set(key, { dose, date });
  }
  const doses = [...late.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.dose.vaccine.localeCompare(b.dose.vaccine, 'pt-BR'))
    .flatMap(({ dose }): HealthNotice[] => {
      const person = name(dose.person_id);
      if (!person) return [];
      return [
        {
          kind: 'vaccination',
          personId: person.id,
          sourceId: dose.id,
          item: dose.vaccine,
          text: `Vacina ${dose.vaccine} de ${shownName(person)} atrasada`,
          taskId: open(dose.id),
        },
      ];
    });
  const exams = (data.exams ?? []).flatMap((exam): HealthNotice[] => {
    const days = requestedDays(exam, now);
    const person = name(exam.person_id);
    if (days === null || !person) return [];
    return [
      {
        kind: 'exam',
        personId: person.id,
        sourceId: exam.id,
        item: exam.name,
        text: `Exame ${exam.name} de ${shownName(person)} pedido há ${days} dias`,
        taskId: open(exam.id),
      },
    ];
  });
  return [...doses, ...exams];
}

/**
 * A tarefa que "Criar tarefa" abre. O título só diz o que é quando todo adulto vê a saúde da pessoa:
 * tarefa é de todos os adultos (docs/modulos/saude.md).
 */
export function noticeTask(data: TodayData, notice: HealthNotice, now: Date = new Date()): TaskDraft {
  const person = data.people.find((one) => one.id === notice.personId)!;
  const adults = data.users.filter((user) => user.active !== false && user.role !== 'child');
  // Para um adulto o título é sempre neutro; o de criança só diz o que é se todo adulto a vê.
  const everyone = isChildAge(person.birth_date, now) && adults.every(
    (user) => user.person_id === person.id || !!person.guardian_user_ids?.includes(user.id),
  );
  const detailed =
    notice.kind === 'vaccination'
      ? `Dar a dose de ${notice.item} de ${shownName(person)}`
      : `Agendar ${notice.item} de ${shownName(person)}`;
  const tag = data.tags?.find((one) => one.name === 'saúde')?.id;
  return {
    ...draftOf(),
    title: everyone ? detailed.slice(0, 120).trim() : 'Marcar consulta',
    tagIds: everyone && tag ? [tag] : [],
    personId: data.users.find((user) => user.id === data.userId)?.person_id ?? '',
    source: { kind: notice.kind, id: notice.sourceId },
  };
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

  const mine = currentTasks(data.tasks, data.completions).filter(myTask);
  const open = orderTasks(mine.filter((task) => !task.done_at));
  // Da lista crua: a série que acabou hoje some de `mine`, e a conclusão dela ainda conta.
  const mineIds = new Set(data.tasks.filter(myTask).map((task) => task.id));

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

  const last = addDays(today, COMING_DAYS);
  const [day, ...next] = agendaDays(data.events, data.exceptions, today, last, zone, undefined, data.people);
  const myBirthday = (one: Birthday) => !onlyMine || one.person.id === me;
  // O que dura vários dias aparece uma vez, e o que já está em hoje não se repete aqui.
  const seen = new Set(day!.items.map((one) => one.key));
  const coming = next.flatMap(({ date, birthdays, items }): Coming[] => [
    ...birthdays.filter(myBirthday).map((birthday): Coming => ({ kind: 'birthday', date, birthday })),
    ...items
      .filter((item) => !seen.has(item.key) && myEvent(item.event))
      .map((item): Coming => {
        seen.add(item.key);
        const end = daysOf(item.instance, zone)[1];
        return { kind: 'event', date, item, until: end > date ? end : undefined };
      }),
  ]);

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
    alerts: [...papers, ...healthNotices(data, now), ...late],
    doses: doseLines(data, now, zone),
    birthdays: day!.birthdays.filter(myBirthday),
    events: day!.items.filter((one) => myEvent(one.event)),
    // A ordenação é estável: dentro de cada um, vale a ordem pela hora.
    tasks: open
      .filter((task) => task.due_date === today)
      .sort((a, b) => owner(a).localeCompare(owner(b), 'pt-BR')),
    allDone: allDoneToday(
      mine,
      now,
      data.completions.filter((one) => mineIds.has(one.task_id)),
    ),
    // A que repete não se adianta: marcar a de hoje faria surgir a de amanhã.
    nextTasks: open.filter((task) => !task.recurrence && !!task.due_date && task.due_date > today && task.due_date <= last),
    reminders,
    shopping,
    coming,
  };
}

/**
 * O que ainda falta hoje, para a frase de situação (ADR 0045): eventos que não acabaram e tarefas abertas com
 * prazo hoje, no filtro escolhido, e os lembretes que ainda vão tocar para mim (que são sempre do usuário).
 */
export function leftToday(today: Today, now: Date): number {
  // O de dia todo só acaba no fim do dia; o que está acontecendo ainda não passou.
  const events = today.events.filter((item) => item.instance.allDay || Date.parse(item.instance.end) > now.getTime());
  return events.length + today.tasks.length + today.reminders.length;
}

/** "4 coisas pra hoje.", "1 coisa pra hoje." ou "Nada pra hoje.". */
export const situationText = (count: number): string =>
  count === 0 ? 'Nada pra hoje.' : count === 1 ? '1 coisa pra hoje.' : `${count} coisas pra hoje.`;

/** "sex, 11/06". */
export const shortDay = (date: string): string => `${dayTitle(date).slice(0, 3)}, ${date.slice(8)}/${date.slice(5, 7)}`;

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
