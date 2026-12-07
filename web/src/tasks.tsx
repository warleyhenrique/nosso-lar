import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createTask, deleteTask, listGroups, listPeople, listTags, listTasks, listUsers, updateTask } from './api';
import type { ApiError, Group, Person, Tag, Task, TaskCreate } from './api';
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
import {
  allDoneToday,
  canUnmark,
  doneByText,
  doneTasks,
  draftFields,
  draftOf,
  dueText,
  markFields,
  nothingWith,
  openSummary,
  overdue,
  sections,
  withTag,
} from './task-rules';
import type { Grouping, TaskDraft } from './task-rules';
import { cx, FOCUS } from './ui/cx';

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

type Data = { tasks: Task[]; tags: Tag[]; people: Person[]; groups: Group[]; names: Map<string, string> };

/** Web "Tarefas": a tabela agrupada e, ao lado, a tarefa escolhida ou o formulário. */
export function TasksScreen({ onExpired }: { onExpired: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [grouping, setGrouping] = useState<Grouping>('person');
  const [tagId, setTagId] = useState('');
  const [onlyDone, setOnlyDone] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  /** A tarefa como estava ao abrir o formulário: só o que a pessoa mudar vai. */
  const [form, setForm] = useState<Task | 'new' | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  /** Só a resposta do último pedido vale. */
  const wanted = useRef(0);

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
      const [tasks, tags, people, groups, users] = await Promise.all([
        listTasks(),
        listTags(),
        listPeople(),
        listGroups(),
        listUsers(),
      ]);
      if (wanted.current !== mine) return;
      const problem = tasks.error ?? tags.error ?? people.error ?? groups.error ?? users.error;
      if (problem) return fail(problem);
      const person = new Map(people.data!.map((item) => [item.id, item]));
      const names = new Map<string, string>();
      for (const user of users.data!) {
        const found = person.get(user.person_id);
        if (found) names.set(user.id, shownName(found));
      }
      setData({ tasks: tasks.data!, tags: tags.data!, people: people.data!, groups: groups.data!, names });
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
  const { tasks, tags, people, groups, names } = data;
  const selected = tasks.find((task) => task.id === selectedId);
  const filtered = withTag(tasks, tagId);
  const open = filtered.filter((task) => !task.done_at);
  const blocks = sections(grouping, open, data, now, !tagId);
  const recent = doneTasks(filtered, now, false);
  const person = new Map(people.map((item) => [item.id, item]));
  const group = new Map(groups.map((item) => [item.id, item]));
  const tag = new Map(tags.map((item) => [item.id, item]));

  const mark = (task: Task) =>
    void run(() => updateTask(task.id, markFields(!task.done_at, new Date())), task.done_at ? NOT_TODAY : undefined);

  async function save(opened: Task | 'new', draft: TaskDraft) {
    const before = opened === 'new' ? null : draftOf(opened);
    const fields = draftFields(before, draft);
    if (!draft.title.trim()) return;
    if (opened !== 'new' && !Object.keys(fields).length) return setForm(null);
    setSaving(true);
    let created = '';
    const ok = await run(async () => {
      if (opened !== 'new') return updateTask(opened.id, fields);
      const result = await createTask(fields as TaskCreate);
      if (result.error) return result.error;
      created = result.data.id;
      return null;
    });
    setSaving(false);
    if (!ok) return;
    setForm(null);
    if (created) setSelectedId(created);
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

  const due = (task: Task) => {
    if (!task.due_date) return <span className="text-on-surface-variant">Sem data</span>;
    const text = dueText(task.due_date, task.due_time, now);
    if (!overdue(task, now)) return text;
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

  const row = (task: Task) => (
    <TableRow key={task.id} selected={task.id === selectedId} onSelect={() => choose(task)}>
      <Td>
        <button
          type="button"
          role="checkbox"
          aria-checked={!!task.done_at}
          aria-label={`Feita: ${task.title}`}
          disabled={!!task.done_at && !canUnmark(task, now)}
          className={cx(
            'group/mark grid size-11 cursor-pointer place-items-center rounded-full disabled:cursor-default disabled:opacity-50',
            FOCUS,
          )}
          onClick={(event) => {
            // Marcar não escolhe a linha.
            event.stopPropagation();
            mark(task);
          }}
        >
          <span
            className="grid size-5 place-items-center rounded-sm border-[1.5px] border-outline bg-surface-bright text-on-primary group-aria-checked/mark:border-primary group-aria-checked/mark:bg-primary *:opacity-0 group-aria-checked/mark:*:opacity-100"
            aria-hidden="true"
          >
            <Icon name="done" size={16} />
          </span>
        </button>
      </Td>
      <Td>
        <span className="flex flex-col items-start gap-1 py-2">
          <span className={cx('wrap-anywhere', task.done_at && 'text-on-surface-variant line-through')}>
            {task.title}
          </span>
          {task.done_at && (
            <span className="text-body-sm text-on-surface-variant">
              {doneByText(names.get(task.done_by ?? ''))}
            </span>
          )}
          {chips(task)}
        </span>
      </Td>
      <Td>{who(task)}</Td>
      <Td>{due(task)}</Td>
    </TableRow>
  );

  const head = (
    <>
      <Th>Feita</Th>
      <Th>Tarefa</Th>
      <Th>Quem faz</Th>
      <Th>Prazo</Th>
    </>
  );

  const doneTable = (list: Task[]) => (
    <Table label="Feitas" head={head}>
      {list.map(row)}
    </Table>
  );

  const newTask = (
    <LarButton icon="add" onClick={() => setForm('new')}>
      Nova tarefa
    </LarButton>
  );

  const muted = (text: string) => <p className="m-0 px-4 py-3 text-body-md text-on-surface-variant">{text}</p>;

  const list = () => {
    if (onlyDone) {
      const all = doneTasks(filtered, now, true);
      return <LarCard>{all.length ? doneTable(all) : muted('Nenhuma tarefa feita.')}</LarCard>;
    }
    return (
      <LarCard className="flex flex-col gap-3">
        {allDoneToday(filtered, now) && <p className="m-0 px-4 text-title-md text-on-surface">Tudo feito por hoje.</p>}
        {blocks.length > 0 ? (
          <Table label="Tarefas" head={head} grouped>
            {blocks.map((block) => (
              <TableGroup key={block.key} title={block.title} columns={COLUMNS}>
                {block.tasks.length ? (
                  block.tasks.map(row)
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
          tagId && muted('Nenhuma tarefa aberta com essa etiqueta.')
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

  const detail = (task: Task) => (
    <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Tarefa: ${task.title}`}>
      <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{task.title}</h2>
      <DescriptionList
        items={[
          { term: 'Quem faz', detail: who(task) },
          { term: 'Prazo', detail: due(task) },
          { term: 'Etiquetas', detail: chips(task) ?? 'Nenhuma' },
          ...(task.notes
            ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap wrap-anywhere">{task.notes}</span> }]
            : []),
          ...(task.done_at ? [{ term: 'Situação', detail: doneByText(names.get(task.done_by ?? '')) }] : []),
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        {!task.done_at && <LarButton onClick={() => mark(task)}>Marcar como feita</LarButton>}
        {task.done_at && canUnmark(task, now) && <LarButton onClick={() => mark(task)}>Desmarcar</LarButton>}
        <LarButton variant="secondary" icon="edit" onClick={() => setForm(task)}>
          Editar
        </LarButton>
        <LarButton variant="danger" onClick={() => setRemoving(task)}>
          Apagar
        </LarButton>
      </div>
    </LarCard>
  );

  const panel = form ? (
    <TaskForm
      key={form === 'new' ? 'new' : form.id}
      opened={form}
      data={data}
      saving={saving}
      onSave={(draft) => void save(form, draft)}
      onCancel={() => setForm(null)}
    />
  ) : selected ? (
    detail(selected)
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
          />
          <p className="m-0 text-body-sm text-on-surface-variant">
            {openSummary(tasks.filter((task) => !task.done_at).length)}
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
        {panel && <div className="xl:col-span-5">{panel}</div>}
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
  data,
  saving,
  onSave,
  onCancel,
}: {
  opened: Task | 'new';
  data: Data;
  saving: boolean;
  onSave: (draft: TaskDraft) => void;
  onCancel: () => void;
}) {
  const before = draftOf(opened === 'new' ? undefined : opened);
  const [date, setDate] = useState(before.date);
  const known = new Set(data.tags.map((tag) => tag.id));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [kind, id] = String(form.get('who')).split(':');
    onSave({
      title: String(form.get('title')),
      notes: String(form.get('notes')),
      personId: kind === 'person' ? id! : '',
      groupId: kind === 'group' ? id! : '',
      date,
      time: String(form.get('time') ?? ''),
      // Etiqueta que a tela não conhece fica como estava.
      tagIds: [...form.getAll('tag').map(String), ...before.tagIds.filter((tag) => !known.has(tag))],
    });
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={opened === 'new' ? 'Nova tarefa' : 'Editar tarefa'} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">
          {opened === 'new' ? 'Nova tarefa' : 'Editar tarefa'}
        </h2>
        <LarTextField label="Título" name="title" defaultValue={before.title} maxLength={120} required autoFocus />
        <LarSelect
          label="Quem faz"
          name="who"
          defaultValue={
            before.personId ? `person:${before.personId}` : before.groupId ? `group:${before.groupId}` : ''
          }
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
          <LarTextField label="Prazo" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          <LarTextField label="Hora" type="time" name="time" defaultValue={before.time} disabled={!date} />
        </div>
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
          </div>
        </fieldset>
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
