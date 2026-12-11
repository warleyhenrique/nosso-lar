import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createTask,
  createTaskCompletion,
  deleteTask,
  deleteTaskCompletion,
  listGroups,
  listPeople,
  listReminders,
  listTags,
  listTaskCompletions,
  listTasks,
  listUsers,
  updateTask,
} from './api';
import type {
  ApiError,
  Group,
  Me,
  Person,
  Reminder,
  Tag,
  Task,
  TaskCompletion,
  TaskCreate,
  User,
} from './api';
import {
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterChips,
  IconTile,
  LarButton,
  LarCard,
  LarCheckbox,
  LarSelect,
  LarTextArea,
  LarTextField,
  MarkButton,
  Notice,
  PageHeader,
  Segmented,
  Table,
  TableGroup,
  TableRow,
  TagChip,
  Td,
  Th,
} from './components';
import { Icon } from './icons';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';
import { ownReminder, TASK_LEAD_OPTIONS, taskLead, taskRecipients, warnChange } from './reminder-rules';
import type { Warn } from './reminder-rules';
import { RepeatFields } from './repeat';
import { TagsPanel } from './tags';
import {
  allDoneToday,
  canUnmark,
  currentTasks,
  doneByText,
  doneEntries,
  draftFields,
  draftOf,
  dueText,
  homeToday,
  lastCompletion,
  markedText,
  markFields,
  nothingWith,
  openSummary,
  overdue,
  repeatDetail,
  repeatProblem,
  repeatText,
  sections,
  withTag,
} from './task-rules';
import type { DoneEntry, Grouping, TaskDraft } from './task-rules';
import { cx, FOCUS } from './ui/cx';
import { applyWarn, useWarn, WarnFields } from './warn-fields';

export const TASKS_PATH = '/tarefas';

const GROUPINGS: { value: Grouping; label: string }[] = [
  { value: 'person', label: 'Por pessoa' },
  { value: 'tag', label: 'Por etiqueta' },
  { value: 'date', label: 'Por data' },
];
/** O filtro "Feitas" divide a mesma fileira das etiquetas, que têm id. */
const DONE = 'done';
const COLUMNS = 4;
const NOT_TODAY = 'Só dá para desmarcar no mesmo dia.';
const GONE = 'Essa tarefa foi apagada em outro aparelho.';
const TAKEN = 'Alguém já marcou essa.';
const TASK_WITHOUT_WARN = 'A tarefa foi salva, mas o aviso não. Confira em Lembretes.';

type Data = {
  tasks: Task[];
  completions: TaskCompletion[];
  tags: Tag[];
  people: Person[];
  groups: Group[];
  names: Map<string, string>;
  users: User[];
  reminders: Reminder[];
};

/** Web "Tarefas": a tabela agrupada e, ao lado, a tarefa escolhida ou o formulário. */
export function TasksScreen({
  me,
  onExpired,
  taskId = '',
  startNew = false,
  prefill,
}: {
  me?: Me;
  onExpired: () => void;
  taskId?: string;
  /** Vindo do "Adicionar" do Hoje: já abre o formulário. */
  startNew?: boolean;
  /** A tarefa nova já preenchida, vinda de um aviso de saúde. */
  prefill?: TaskDraft;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [grouping, setGrouping] = useState<Grouping>('person');
  const [tagId, setTagId] = useState('');
  const [onlyDone, setOnlyDone] = useState(false);
  const [selectedId, setSelectedId] = useState(taskId);
  /** A tarefa como estava ao abrir o formulário: só o que a pessoa mudar vai. */
  const [form, setForm] = useState<Task | 'new' | null>(startNew ? 'new' : null);
  const [removing, setRemoving] = useState<Task | null>(null);
  /** O preenchimento do aviso vale só para o primeiro formulário. */
  const [seed, setSeed] = useState(prefill);
  const [editingTags, setEditingTags] = useState(false);
  const [saving, setSaving] = useState(false);
  const panelBox = useRef<HTMLDivElement>(null);
  /** Só a resposta do último pedido vale. */
  const wanted = useRef(0);
  /** Dois cliques seguidos não marcam a mesma ocorrência duas vezes. */
  const marking = useRef(new Set<string>());

  const fail = useCallback(
    (problem: ApiError, message = errorMessage(problem)) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(message);
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    const mine = ++wanted.current;
    try {
      const [tasks, completions, tags, people, groups, users, reminders] = await Promise.all([
        listTasks(),
        listTaskCompletions(),
        listTags(),
        listPeople(),
        listGroups(),
        listUsers(),
        listReminders(),
      ]);
      if (wanted.current !== mine) return;
      const problem =
        tasks.error ??
        completions.error ??
        tags.error ??
        people.error ??
        groups.error ??
        users.error ??
        reminders.error;
      if (problem) return fail(problem);
      const person = new Map(people.data!.map((item) => [item.id, item]));
      const names = new Map<string, string>();
      for (const user of users.data!) {
        const found = person.get(user.person_id);
        if (found) names.set(user.id, shownName(found));
      }
      setData({
        tasks: tasks.data!,
        completions: completions.data!,
        tags: tags.data!,
        people: people.data!,
        groups: groups.data!,
        names,
        users: users.data!,
        reminders: reminders.data!,
      });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  // A web é só online: ao voltar para a aba, busca o que os celulares mudaram.
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  // Em tela estreita o painel fica embaixo da tabela: sem rolar até ele, o clique parece não fazer nada.
  useEffect(() => {
    panelBox.current?.scrollIntoView?.({ block: 'nearest' });
    // `!!data`: vindo da Agenda, a tarefa já está escolhida antes de a lista chegar.
  }, [selectedId, form, !!data]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null>, invalid?: string): Promise<boolean> {
    try {
      const problem = await action();
      if (!problem) {
        await load();
        return true;
      }
      const gone = problem.error === 'deleted' || problem.error === 'not_found';
      const message = gone ? GONE : problem.error === 'invalid' ? invalid : undefined;
      // Primeiro recarrega, que limpa o erro; depois diz o que houve.
      if (message) await load();
      if (gone) setForm(null);
      fail(problem, message);
      return false;
    } catch {
      setError(OFFLINE);
      return false;
    }
  }

  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const now = new Date();
  const { tasks, completions, tags, people, groups, names } = data;
  const current = currentTasks(tasks, completions);
  const shown = current.find((task) => task.id === selectedId);
  // Com repetição e sem ocorrência aberta, só se chega à tarefa pelas "Feitas".
  const selected = shown ?? tasks.find((task) => task.id === selectedId);
  const filtered = withTag(current, tagId);
  // As feitas saem das tarefas guardadas: a que repete aparece pelas conclusões.
  const stored = withTag(tasks, tagId);
  const shownCompletions = completions.filter((one) => stored.some((task) => task.id === one.task_id));
  const open = filtered.filter((task) => !task.done_at);
  const blocks = sections(grouping, open, data, now, !tagId);
  const recent = doneEntries(stored, completions, now, false);
  const person = new Map(people.map((item) => [item.id, item]));
  const group = new Map(groups.map((item) => [item.id, item]));
  const tag = new Map(tags.map((item) => [item.id, item]));

  /** A trava é de cada tarefa ou conclusão: marcar uma não segura as outras. */
  async function once(key: string, action: () => Promise<ApiError | null>, invalid?: string) {
    if (marking.current.has(key)) return;
    marking.current.add(key);
    await run(action, invalid);
    marking.current.delete(key);
  }

  const complete = (task: Task, skipped: boolean) =>
    void once(
      task.id,
      () => createTaskCompletion({ task_id: task.id, occurrence_date: task.due_date!, skipped }),
      TAKEN,
    );

  const unmark = (completion: TaskCompletion) =>
    void once(completion.id, async () => {
      const problem = await deleteTaskCompletion(completion.id);
      // Já desfeita em outro aparelho: é o que se queria.
      if (problem?.error !== 'not_found') return problem;
      return null;
    }, NOT_TODAY);

  const mark = (task: Task) => {
    if (task.recurrence) complete(task, false);
    else
      void once(
        task.id,
        () => updateTask(task.id, markFields(!task.done_at, new Date())),
        task.done_at ? NOT_TODAY : undefined,
      );
  };

  const userId = me?.user_id ?? '';
  const own = (taskId: string | undefined) => ownReminder(data.reminders, taskId, userId);

  async function save(opened: Task | 'new', draft: TaskDraft, warn: Warn) {
    const before = opened === 'new' ? null : draftOf(opened);
    const today = homeToday(new Date());
    const fields = draftFields(before, draft, today);
    if (!draft.title.trim() || repeatProblem(before, draft, today)) return;
    const existing = opened === 'new' ? undefined : own(opened.id);
    const changed = opened === 'new' || Object.keys(fields).length > 0;
    const warns = opened === 'new' || !!warn.touched;
    if (!changed && !(warns && warnChange(existing, 'task', (opened as Task).id, warn))) return setForm(null);
    setSaving(true);
    let created = '';
    let refused: ApiError | null = null;
    const ok = await run(async () => {
      let id = opened === 'new' ? '' : opened.id;
      if (opened === 'new') {
        const result = await createTask(fields as TaskCreate);
        if (result.error) return result.error;
        id = created = result.data.id;
      } else if (changed) {
        const problem = await updateTask(opened.id, fields);
        if (problem) return problem;
      }
      const change = warns ? warnChange(existing, 'task', id, warn) : null;
      // A tarefa já foi: com o aviso recusado, o formulário fecha, senão salvar de novo a duplicaria.
      refused = change ? await applyWarn(change) : null;
      return null;
    });
    setSaving(false);
    if (!ok) return;
    setForm(null);
    if (created) setSelectedId(created);
    if (refused) fail(refused, TASK_WITHOUT_WARN);
  }

  async function remove(task: Task) {
    setRemoving(null);
    if (await run(() => deleteTask(task.id))) setSelectedId('');
  }

  const who = (task: Task) => {
    const one = task.assignee_person_id ? person.get(task.assignee_person_id) : undefined;
    const many = task.assignee_group_id ? group.get(task.assignee_group_id) : undefined;
    if (!one && !many) return <span className="text-on-surface-variant">Sem dono</span>;
    return (
      <span className="inline-flex items-center gap-2">
        {one ? <Avatar person={one} size={32} /> : <IconTile icon="family" />}
        {one ? shownName(one) : many!.name}
      </span>
    );
  };

  /** `over`: a série acabou, e o prazo guardado não está atrasado. */
  const due = (task: Task, over = false) => {
    if (!task.due_date) return <span className="text-on-surface-variant">Sem data</span>;
    const text = dueText(task.due_date, task.due_time, now);
    if (over || !overdue(task, now)) return text;
    return (
      <span className="inline-flex items-center gap-1 text-error">
        <Icon name="attention" size={16} />
        Atrasada: {text}
      </span>
    );
  };

  const chips = (task: Task) => {
    const found = (task.tag_ids ?? []).flatMap((id) => tag.get(id) ?? []);
    return found.length ? (
      <span className="flex flex-wrap gap-1">
        {found.map((item) => (
          <TagChip key={item.id} color={item.color}>
            {item.name}
          </TagChip>
        ))}
      </span>
    ) : null;
  };

  const choose = (task: Task) => {
    setSelectedId(task.id);
    setForm(null);
  };

  /** Uma linha: a tarefa, ou (em "Feitas") uma conclusão da que repete. */
  const row = ({ task, completion }: DoneEntry) => {
    const done = completion ?? (task.done_at ? task : undefined);
    const skipped = !!completion?.skipped;
    return (
      <TableRow
        key={completion?.id ?? task.id}
        selected={task.id === selectedId}
        onSelect={() => choose(task)}
      >
        <Td>
          <MarkButton
            checked={!!done}
            label={`${skipped ? 'Pulada' : 'Feita'}: ${task.title}`}
            disabled={!!done && !canUnmark(done, now)}
            onClick={(event) => {
              // Marcar não escolhe a linha.
              event.stopPropagation();
              if (completion) unmark(completion);
              else mark(task);
            }}
          />
        </Td>
        <Td>
          <span className="flex flex-col items-start gap-1 py-2">
            <span className={cx('wrap-anywhere', done && 'text-on-surface-variant line-through')}>{task.title}</span>
            {done && (
              <span className="text-body-sm text-on-surface-variant">
                {markedText(names.get(done.done_by ?? ''), skipped)}
              </span>
            )}
            {!done && task.recurrence && (
              <span className="inline-flex items-center gap-1 text-body-sm text-on-surface-variant">
                <Icon name="repeat" size={16} />
                {repeatText(task.recurrence)}
              </span>
            )}
            {chips(task)}
          </span>
        </Td>
        <Td>{who(task)}</Td>
        <Td>{completion ? dueText(completion.occurrence_date, undefined, now) : due(task)}</Td>
      </TableRow>
    );
  };

  const openRow = (task: Task) => row({ task });

  const head = (
    <>
      <Th>Feita</Th>
      <Th>Tarefa</Th>
      <Th>Quem faz</Th>
      <Th>Prazo</Th>
    </>
  );

  const doneTable = (list: DoneEntry[]) => (
    <Table label="Feitas" head={head}>
      {list.map(row)}
    </Table>
  );

  const newTask = (
    <LarButton
      icon="add"
      onClick={() => {
        setSeed(undefined);
        setForm('new');
      }}
    >
      Nova tarefa
    </LarButton>
  );

  const muted = (text: string) => <p className="m-0 px-4 py-3 text-body-md text-on-surface-variant">{text}</p>;

  const list = () => {
    if (onlyDone) {
      const all = doneEntries(stored, completions, now, true);
      return <LarCard>{all.length ? doneTable(all) : muted('Nenhuma tarefa feita.')}</LarCard>;
    }
    return (
      <LarCard className="flex flex-col gap-3">
        {allDoneToday(filtered, now, shownCompletions) && <p className="m-0 px-4 text-title-md text-on-surface">Tudo feito por hoje.</p>}
        {blocks.length > 0 ? (
          <Table label="Tarefas" head={head} grouped>
            {blocks.map((block) => (
              <TableGroup key={block.key} title={block.title} columns={COLUMNS}>
                {block.tasks.length ? (
                  block.tasks.map(openRow)
                ) : (
                  <tr>
                    <td colSpan={COLUMNS} className="px-4 pb-3 text-body-md text-on-surface-variant">
                      {nothingWith(block.title)}
                    </td>
                  </tr>
                )}
              </TableGroup>
            ))}
          </Table>
        ) : (
          muted(tagId ? 'Nenhuma tarefa aberta com essa etiqueta.' : 'Nenhuma tarefa aberta.')
        )}
        {recent.length > 0 && (
          <details className="border-t border-outline-variant/60 pt-3">
            <summary className={cx('cursor-pointer rounded-md px-4 text-label-lg text-on-surface-variant', FOCUS)}>
              Feitas ({recent.length})
            </summary>
            {doneTable(recent)}
          </details>
        )}
      </LarCard>
    );
  };

  const lastMark = (task: Task) => {
    const last = lastCompletion(completions, task.id);
    if (!last) return null;
    const day = last.done_at ? `${dueText(homeToday(new Date(last.done_at)), undefined, now)}, ` : '';
    return (
      <span className="flex flex-wrap items-center gap-2">
        {day}
        {markedText(names.get(last.done_by ?? ''), last.skipped)}
        {canUnmark(last, now) && (
          <LarButton variant="ghost" onClick={() => unmark(last)}>
            Desmarcar a última
          </LarButton>
        )}
      </span>
    );
  };

  /** `over`: com repetição e sem ocorrência aberta. */
  const detail = (task: Task, over: boolean) => (
    <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Tarefa: ${task.title}`}>
      <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{task.title}</h2>
      <DescriptionList
        items={[
          { term: 'Quem faz', detail: who(task) },
          { term: 'Prazo', detail: due(task, over) },
          ...(task.recurrence
            ? [{ term: 'Repetição', detail: repeatDetail(task.recurrence, task.due_date) }]
            : []),
          ...(task.recurrence && lastCompletion(completions, task.id)
            ? [{ term: 'Última', detail: lastMark(task) }]
            : []),
          { term: 'Etiquetas', detail: chips(task) ?? 'Nenhuma' },
          // Só vem para quem vê a saúde da pessoa (docs/02-permissoes.md).
          ...(task.source_id ? [{ term: 'Origem', detail: 'Criada a partir de um aviso de saúde' }] : []),
          ...(task.notes
            ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap wrap-anywhere">{task.notes}</span> }]
            : []),
          ...(task.done_at && !task.recurrence
            ? [{ term: 'Situação', detail: doneByText(names.get(task.done_by ?? '')) }]
            : []),
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        {!over && !task.done_at && <LarButton onClick={() => mark(task)}>Marcar como feita</LarButton>}
        {!task.recurrence && task.done_at && canUnmark(task, now) && (
          <LarButton onClick={() => mark(task)}>Desmarcar</LarButton>
        )}
        {!over && task.recurrence && (
          // Em destaque quando a ocorrência está atrasada.
          <LarButton variant={overdue(task, now) ? 'primary' : 'secondary'} onClick={() => complete(task, true)}>
            Pular esta
          </LarButton>
        )}
        <LarButton variant="secondary" icon="edit" onClick={() => setForm(task)}>
          Editar
        </LarButton>
        <LarButton variant="danger" onClick={() => setRemoving(task)}>
          Apagar
        </LarButton>
      </div>
    </LarCard>
  );

  const tagsPanel = editingTags && (
    <TagsPanel tags={tags} onChanged={load} onClose={() => setEditingTags(false)} />
  );
  // As etiquetas abrem embaixo do formulário, que continua como estava.
  const panel = form ? (
    <div className="flex flex-col gap-4">
      <TaskForm
        key={form === 'new' ? 'new' : form.id}
        opened={form}
        prefill={seed}
        data={data}
        me={userId}
        own={form === 'new' ? undefined : own(form.id)}
        saving={saving}
        onSave={(draft, warn) => void save(form, draft, warn)}
        onTags={() => setEditingTags(true)}
        onCancel={() => setForm(null)}
      />
      {tagsPanel}
    </div>
  ) : editingTags ? (
    tagsPanel
  ) : selected ? (
    detail(selected, !shown)
  ) : null;

  return (
    <>
      <PageHeader title="Tarefas" description="Combinados e rotinas da casa, com quem faz e prazo." actions={newTask} />
      {error && <Notice kind="error">{error}</Notice>}
      {tasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-4">
          <Segmented label="Agrupar" options={GROUPINGS} value={grouping} onChange={setGrouping} />
          <FilterChips
            label="Filtrar tarefas"
            multiple
            options={[
              ...tags.map((item) => ({ value: item.id, label: item.name })),
              { value: DONE, label: 'Feitas' },
            ]}
            value={[tagId, onlyDone ? DONE : '']}
            onChange={(value) => {
              if (value === DONE) setOnlyDone(!onlyDone);
              else setTagId(value === tagId ? '' : value);
            }}
            trailing={
              <LarButton variant="ghost" onClick={() => setEditingTags(true)}>
                Etiquetas
              </LarButton>
            }
          />
          <p className="m-0 text-body-sm text-on-surface-variant">
            {openSummary(current.filter((task) => !task.done_at).length)}
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className={panel ? 'xl:col-span-7' : 'xl:col-span-12'}>
          {tasks.length ? (
            list()
          ) : (
            <EmptyState icon="tasks" title="Nenhuma tarefa" action={newTask}>
              Comece pelo que se repete: lixo, contas, mochila.
            </EmptyState>
          )}
        </div>
        {panel && (
          <div ref={panelBox} className="xl:sticky xl:top-6 xl:col-span-5">
            {panel}
          </div>
        )}
      </div>
      {removing && (
        <ConfirmDialog
          title={`Apagar “${removing.title}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => void remove(removing)}
        >
          Ela some também nos celulares.
        </ConfirmDialog>
      )}
    </>
  );
}

/** "Nova tarefa" e editar: o título primeiro, o resto opcional embaixo. */
function TaskForm({
  opened,
  prefill,
  data,
  me,
  own,
  saving,
  onSave,
  onTags,
  onCancel,
}: {
  opened: Task | 'new';
  prefill?: TaskDraft;
  data: Data;
  me: string;
  /** O aviso que este usuário já tem para a tarefa. */
  own?: Reminder;
  saving: boolean;
  onSave: (draft: TaskDraft, warn: Warn) => void;
  onTags: () => void;
  onCancel: () => void;
}) {
  const before = opened === 'new' ? (prefill ?? draftOf()) : draftOf(opened);
  const [date, setDate] = useState(before.date);
  const [repeat, setRepeat] = useState(before.repeat);
  const [problem, setProblem] = useState('');
  const today = homeToday(new Date());
  const known = new Set(data.tags.map((tag) => tag.id));
  const [who, setWho] = useState(
    before.personId ? `person:${before.personId}` : before.groupId ? `group:${before.groupId}` : '',
  );
  const [whoKind, whoId = ''] = who.split(':');
  const warn = useWarn(
    own,
    taskRecipients(
      me,
      whoKind === 'person' ? whoId : '',
      whoKind === 'group' ? whoId : '',
      data.people,
      data.groups,
      data.users,
    ),
    data.users,
  );
  // Sem prazo não há quando avisar.
  const lead = !date || warn.lead === null ? null : taskLead(warn.lead);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [kind, id] = String(form.get('who')).split(':');
    const draft: TaskDraft = {
      title: String(form.get('title')),
      notes: String(form.get('notes')),
      personId: kind === 'person' ? id! : '',
      groupId: kind === 'group' ? id! : '',
      date,
      time: String(form.get('time') ?? ''),
      // Etiqueta que a tela não conhece fica como estava.
      tagIds: [...form.getAll('tag').map(String), ...before.tagIds.filter((tag) => !known.has(tag))],
      repeat,
      source: before.source,
    };
    const wrong = repeatProblem(opened === 'new' ? null : before, draft, today);
    setProblem(wrong);
    if (!wrong) onSave(draft, { lead, recipients: warn.recipients, touched: warn.touched || (!date && !!before.date) });
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={opened === 'new' ? 'Nova tarefa' : 'Editar tarefa'} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">
          {opened === 'new' ? 'Nova tarefa' : 'Editar tarefa'}
        </h2>
        <LarTextField
          label="Título"
          name="title"
          defaultValue={before.title}
          maxLength={120}
          // Só espaços não é título: o navegador avisa em vez de o botão não fazer nada.
          pattern=".*\S.*"
          required
          autoFocus
        />
        <LarSelect
          label="Quem faz"
          name="who"
          value={who}
          onChange={(event) => setWho(event.target.value)}
        >
          <option value="">Ninguém</option>
          <optgroup label="Pessoas">
            {data.people.map((person) => (
              <option key={person.id} value={`person:${person.id}`}>
                {shownName(person)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Grupos">
            {data.groups.map((group) => (
              <option key={group.id} value={`group:${group.id}`}>
                {group.name}
              </option>
            ))}
          </optgroup>
        </LarSelect>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarTextField
            label="Prazo"
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              // Sem data não há repetição.
              if (!event.target.value) setRepeat(null);
            }}
          />
          <LarTextField label="Hora" type="time" name="time" defaultValue={before.time} disabled={!date} />
        </div>
        <RepeatFields
          value={repeat}
          base={date || today}
          onChange={(rule) => {
            setRepeat(rule);
            setProblem('');
            // Escolher uma repetição sem prazo começa hoje.
            if (rule && !date) setDate(today);
          }}
        />
        {problem && <Notice kind="error">{problem}</Notice>}
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Etiquetas</legend>
          <div className="flex flex-wrap gap-4">
            {data.tags.map((tag) => (
              <LarCheckbox
                key={tag.id}
                label={tag.name}
                name="tag"
                value={tag.id}
                defaultChecked={before.tagIds.includes(tag.id)}
              />
            ))}
            <LarButton variant="ghost" onClick={onTags}>
              Criar ou mudar
            </LarButton>
          </div>
        </fieldset>
        {me && date && (
          <WarnFields
            label="Avisar"
            options={TASK_LEAD_OPTIONS}
            lead={lead}
            onLead={warn.setLead}
            recipients={warn.recipients}
            onRecipients={warn.setRecipients}
            users={data.users}
            people={data.people}
            me={me}
          />
        )}
        <LarTextArea label="Notas" name="notes" defaultValue={before.notes} maxLength={4000} rows={3} />
        <div className="flex items-center gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar tarefa
          </LarButton>
          <LarButton variant="ghost" onClick={onCancel}>
            Cancelar
          </LarButton>
        </div>
      </form>
    </LarCard>
  );
}
