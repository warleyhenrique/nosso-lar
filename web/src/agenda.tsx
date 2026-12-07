import type { FormEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  agendaDays,
  createFields,
  dayTitle,
  deletePlan,
  draftOf,
  draftProblem,
  filterEmptyText,
  instanceOf,
  HOME_ZONE,
  mondayOf,
  monthRange,
  NEW_EVENT,
  newDraft,
  savePlan,
  SCOPE_NAMES,
  scopes,
  SHORT_MONTH,
  shiftMonth,
  splitBlocked,
  whenText,
} from './agenda-rules';
import type { AgendaItem, EventDraft, Operation, Scope } from './agenda-rules';
import {
  createEvent,
  createEventException,
  deleteEvent,
  deleteEventException,
  listEventExceptions,
  listEvents,
  listGroups,
  listPeople,
  listTags,
  updateEvent,
  updateEventException,
} from './api';
import type { ApiError, Event, EventException, Group, Person, Tag } from './api';
import {
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterChips,
  LarButton,
  LarCard,
  LarCheckbox,
  LarTextArea,
  LarTextField,
  Notice,
  PageHeader,
  Segmented,
  TagChip,
} from './components';
import { errorMessage, OFFLINE } from './messages';
import { shownName } from './people';
import { addDays, baseDate } from './recurrence';
import { RepeatFields } from './repeat';
import { TagsPanel } from './tags';
import { homeToday, repeatDetail } from './task-rules';
import { cx, FOCUS } from './ui/cx';
import { personColor } from './ui/person';

export const AGENDA_PATH = '/agenda';

type View = 'month' | 'week';
type Data = { events: Event[]; exceptions: EventException[]; tags: Tag[]; people: Person[]; groups: Group[] };
/** O evento aberto: o id dele e a data original da ocorrência. */
type Chosen = { eventId: string; date: string };
/** `before` é o evento como estava ao abrir: um recarregamento não pode virar mudança de quem edita. */
type Panel = { kind: 'new'; date: string } | { kind: 'edit'; before: EventDraft } | { kind: 'tags' } | null;
/** Uma gravação à espera da escolha "Só este / Este e os próximos / Todos". */
type Question = { title: string; options: Scope[]; hint: string; run: (scope: Scope) => void };

const VIEWS: { value: View; label: string }[] = [
  { value: 'month', label: 'Mês' },
  { value: 'week', label: 'Semana' },
];
const GONE = 'Esse evento foi mudado ou apagado em outro aparelho.';
const MONTHS = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEK_HEAD = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || HOME_ZONE;

/** Aplica as gravações em ordem; `NEW_EVENT` vira o id do evento recém-criado. */
async function apply(operations: Operation[]): Promise<ApiError | null> {
  let created = '';
  for (const one of operations) {
    let problem: ApiError | null | undefined = null;
    if (one.kind === 'createEvent') {
      const result = await createEvent(one.fields);
      if (result.error) problem = result.error;
      else created = result.data.id;
    } else if (one.kind === 'createException') {
      const eventId = one.fields.event_id === NEW_EVENT ? created : one.fields.event_id;
      problem = (await createEventException({ ...one.fields, event_id: eventId })).error;
    } else if (one.kind === 'updateEvent') problem = await updateEvent(one.id, one.fields);
    else if (one.kind === 'updateException') problem = await updateEventException(one.id, one.fields);
    else if (one.kind === 'deleteEvent') problem = await deleteEvent(one.id);
    else problem = await deleteEventException(one.id);
    if (problem) return problem;
  }
  return null;
}

/** Web "Agenda": mês ou semana e, ao lado, o evento escolhido, o formulário ou as etiquetas. */
export function AgendaScreen({ onExpired }: { onExpired: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('month');
  const [day, setDay] = useState(() => homeToday(new Date()));
  const [personId, setPersonId] = useState('');
  const [tagId, setTagId] = useState('');
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [removing, setRemoving] = useState<Event | null>(null);
  const [saving, setSaving] = useState(false);
  const [formTags, setFormTags] = useState(false);
  const panelBox = useRef<HTMLDivElement>(null);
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
      const [events, exceptions, tags, people, groups] = await Promise.all([
        listEvents(),
        listEventExceptions(),
        listTags(),
        listPeople(),
        listGroups(),
      ]);
      if (wanted.current !== mine) return;
      const problem = events.error ?? exceptions.error ?? tags.error ?? people.error ?? groups.error;
      if (problem) return fail(problem);
      setData({
        events: events.data!,
        exceptions: exceptions.data!,
        tags: tags.data!,
        people: people.data!,
        groups: groups.data!,
      });
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  // A web é só online: ao voltar para a aba, busca o que os celulares mudaram.
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  // Em tela estreita o painel fica embaixo: sem rolar até ele, o clique parece não fazer nada.
  useEffect(() => {
    panelBox.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen, panel]);

  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const zone = myZone();
  const today = homeToday(new Date());
  const { events, exceptions, tags, people, groups } = data;
  const [from, to] = view === 'month' ? monthRange(day) : [mondayOf(day), addDays(mondayOf(day), 6)];
  const filtered = !!(personId || tagId);
  const days = agendaDays(events, exceptions, from, to, zone, { personId, tagId });
  const person = new Map(people.map((item) => [item.id, item]));

  const open = chosen ? events.find((item) => item.id === chosen.eventId) : undefined;
  const exception = open && exceptions.find((one) => one.event_id === open.id && one.occurrence_date === chosen!.date);
  const instance = open && chosen ? instanceOf(open, exceptions, chosen.date) : undefined;

  /** Grava, recarrega e fecha o formulário. */
  async function run(operations: Operation[]) {
    setSaving(true);
    try {
      const problem = await apply(operations);
      await load();
      if (!problem) {
        setPanel(null);
        // O que foi apagado ou movido para outra série deixa de estar aberto.
        if (operations.some((one) => one.kind !== 'updateEvent' && one.kind !== 'updateException')) setChosen(null);
      } else {
        const gone = problem.error === 'deleted' || problem.error === 'not_found';
        fail(problem, gone ? GONE : undefined);
      }
    } catch {
      setError(OFFLINE);
    }
    setSaving(false);
  }

  function create(draft: EventDraft) {
    void run([{ kind: 'createEvent', fields: createFields(draft) }]);
  }

  function save(event: Event, date: string, before: EventDraft, after: EventDraft) {
    const plan = (scope: Scope) => savePlan(event, exceptions, date, before, after, scope);
    if (!plan('all').length) return setPanel(null);
    if (!event.recurrence) return void run(plan('all'));
    setQuestion({
      title: 'Mudar quais?',
      options: scopes(event, date, before, after),
      hint: splitBlocked(event, date) ? SHORT_MONTH : '',
      run: (scope) => {
        // Mudando a data, a ocorrência aberta deixa de existir.
        if (before.startDate !== after.startDate) setChosen(null);
        void run(plan(scope));
      },
    });
  }

  function remove(event: Event, date: string) {
    if (!event.recurrence) return setRemoving(event);
    setQuestion({
      title: 'Apagar quais?',
      options: scopes(event, date),
      hint: splitBlocked(event, date) ? SHORT_MONTH : '',
      run: (scope) => void run(deletePlan(event, exceptions, date, scope)),
    });
  }

  const choose = (item: AgendaItem) => {
    setChosen({ eventId: item.event.id, date: item.instance.date });
    setPanel(null);
  };

  const dots = (event: Event) => {
    const found = (event.participant_ids ?? []).flatMap((id) => person.get(id) ?? []);
    return (
      <span className="inline-flex items-center gap-1" aria-label={found.map(shownName).join(', ') || 'Família toda'}>
        {found.slice(0, 3).map((one) => (
          <span key={one.id} className={cx('size-2 rounded-full', personColor(one.color ?? '').dot)} aria-hidden="true" />
        ))}
        {found.length > 3 && <span className="text-label-sm">+{found.length - 3}</span>}
      </span>
    );
  };

  const entry = (item: AgendaItem, date: string) => (
    <button
      key={item.key}
      type="button"
      onClick={() => choose(item)}
      aria-label={`${item.instance.title}, ${dayTitle(date)}`}
      className={cx(
        'flex w-full cursor-pointer items-center gap-1.5 rounded-md bg-surface-container px-2 py-1 text-left text-body-sm text-on-surface hover:bg-surface-container-high',
        FOCUS,
      )}
    >
      {dots(item.event)}
      {item.time && <span className="text-on-surface-variant">{item.time}</span>}
      <span className="min-w-0 flex-1 truncate">{item.instance.title}</span>
    </button>
  );

  const newButton = (
    <LarButton icon="add" onClick={() => setPanel({ kind: 'new', date: day })}>
      Novo evento
    </LarButton>
  );

  const month = () => (
    <LarCard padding="none" className="overflow-x-auto">
      <div className="grid min-w-176 grid-cols-7">
        {WEEK_HEAD.map((name) => (
          <div key={name} className="px-2 py-2 text-label-md text-on-surface-variant">
            {name}
          </div>
        ))}
        {days.map(({ date, items }) => (
          <div
            key={date}
            className={cx(
              'flex min-h-28 flex-col gap-1 border-t border-outline-variant/60 p-1',
              !date.startsWith(day.slice(0, 7)) && 'bg-surface-container-low',
            )}
          >
            <button
              type="button"
              aria-label={`Novo evento em ${dayTitle(date)}`}
              onClick={() => setPanel({ kind: 'new', date })}
              className={cx(
                'size-7 cursor-pointer self-start rounded-full text-label-lg',
                date === today ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container',
                FOCUS,
              )}
            >
              {Number(date.slice(8))}
            </button>
            {items.map((item) => entry(item, date))}
          </div>
        ))}
      </div>
    </LarCard>
  );

  const week = () => (
    <LarCard className="flex flex-col gap-3">
      {!days.some((one) => one.items.length) && !filtered && (
        <p className="m-0 text-body-md text-on-surface-variant">Semana livre por enquanto.</p>
      )}
      {days.map(({ date, items }) => (
        <section key={date} aria-label={dayTitle(date)} className="flex flex-col gap-1">
          <h2 className={cx('m-0 text-title-md', date === today ? 'text-primary' : 'text-on-surface')}>
            {dayTitle(date)}
          </h2>
          {items.map((item) => entry(item, date))}
        </section>
      ))}
    </LarCard>
  );

  const names = (ids: string[]) => ids.flatMap((id) => person.get(id) ?? []).map(shownName).join(', ');

  const detail = (event: Event) => {
    const shown = instance!;
    const found = (event.tag_ids ?? []).flatMap((id) => tags.find((tag) => tag.id === id) ?? []);
    return (
      <LarCard as="article" padding="lg" className="flex flex-col gap-5" aria-label={`Evento: ${shown.title}`}>
        <h2 className="m-0 font-display text-headline-sm wrap-anywhere text-on-surface">{shown.title}</h2>
        <DescriptionList
          items={[
            { term: 'Quando', detail: whenText(shown, event, zone) },
            ...(event.recurrence
              ? [{ term: 'Repetição', detail: repeatDetail(event.recurrence, baseDate(event)) }]
              : []),
            { term: 'Quem', detail: names(event.participant_ids ?? []) || 'Família toda' },
            {
              term: 'Etiquetas',
              detail: found.length ? (
                <span className="flex flex-wrap gap-1">
                  {found.map((tag) => (
                    <TagChip key={tag.id} color={tag.color}>
                      {tag.name}
                    </TagChip>
                  ))}
                </span>
              ) : (
                'Nenhuma'
              ),
            },
            ...(shown.location ? [{ term: 'Local', detail: shown.location }] : []),
            ...(shown.notes
              ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap wrap-anywhere">{shown.notes}</span> }]
              : []),
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <LarButton
            variant="secondary"
            icon="edit"
            onClick={() => setPanel({ kind: 'edit', before: draftOf(event, shown) })}
          >
            Editar
          </LarButton>
          <LarButton variant="danger" onClick={() => remove(event, chosen!.date)}>
            Apagar
          </LarButton>
        </div>
      </LarCard>
    );
  };

  const side = () => {
    if (panel?.kind === 'tags') return <TagsPanel tags={tags} onChanged={load} onClose={() => setPanel(null)} />;
    // As etiquetas abrem embaixo do formulário, que continua como estava.
    const withTags = (form: ReactNode) => (
      <div className="flex flex-col gap-4">
        {form}
        {formTags && <TagsPanel tags={tags} onChanged={load} onClose={() => setFormTags(false)} />}
      </div>
    );
    if (panel?.kind === 'new') {
      return withTags(
        <EventForm
          key={`new:${panel.date}`}
          before={newDraft(panel.date)}
          title="Novo evento"
          people={people}
          groups={groups}
          tags={tags}
          saving={saving}
          onSave={create}
          onTags={() => setFormTags(true)}
          onCancel={() => setPanel(null)}
        />,
      );
    }
    if (!open || !instance) return null;
    if (panel?.kind !== 'edit') return detail(open);
    const { before } = panel;
    return withTags(
      <EventForm
        key={`${open.id}:${chosen!.date}:${exception?.id ?? ''}`}
        before={before}
        title="Editar evento"
        people={people}
        groups={groups}
        tags={tags}
        saving={saving}
        onSave={(after) => save(open, chosen!.date, before, after)}
        onTags={() => setFormTags(true)}
        onCancel={() => setPanel(null)}
      />,
    );
  };

  const aside = side();
  const heading =
    view === 'month' ? MONTHS.format(new Date(`${day}T00:00:00Z`)) : `Semana de ${dayTitle(from).split(', ')[1]}`;
  const step = (direction: number) =>
    setDay(view === 'month' ? shiftMonth(day, direction) : addDays(day, 7 * direction));

  return (
    <>
      <PageHeader title="Agenda" description="Os eventos da família, com quem participa." actions={newButton} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Vista" options={VIEWS} value={view} onChange={setView} />
        <LarButton variant="ghost" onClick={() => step(-1)}>
          Anterior
        </LarButton>
        <LarButton variant="ghost" onClick={() => setDay(today)}>
          Hoje
        </LarButton>
        <LarButton variant="ghost" onClick={() => step(1)}>
          Próximo
        </LarButton>
        <p className="m-0 text-title-md text-on-surface">{heading}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips
          label="Filtrar por pessoa"
          options={people.map((item) => ({ value: item.id, label: shownName(item) }))}
          value={personId}
          onChange={(value) => setPersonId(value === personId ? '' : value)}
        />
        <FilterChips
          label="Filtrar por etiqueta"
          options={tags.map((item) => ({ value: item.id, label: item.name }))}
          value={tagId}
          onChange={(value) => setTagId(value === tagId ? '' : value)}
          trailing={
            <LarButton variant="ghost" onClick={() => setPanel({ kind: 'tags' })}>
              Etiquetas
            </LarButton>
          }
        />
      </div>
      {filtered && !days.some((one) => one.items.length) && (
        <Notice
          kind="info"
          action={
            <LarButton
              variant="ghost"
              onClick={() => {
                setPersonId('');
                setTagId('');
              }}
            >
              Tirar filtro
            </LarButton>
          }
        >
          {filterEmptyText(
            [
              ...people.filter((item) => item.id === personId).map(shownName),
              ...tags.filter((item) => item.id === tagId).map((item) => item.name),
            ],
            view === 'month' ? 'neste mês' : 'nesta semana',
          )}
        </Notice>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className={aside ? 'xl:col-span-8' : 'xl:col-span-12'}>
          {events.length ? (
            view === 'month' ? (
              month()
            ) : (
              week()
            )
          ) : (
            <EmptyState icon="agenda" title="Nada marcado" action={newButton}>
              Comece pelo que se repete: aulas, consultas, reuniões.
            </EmptyState>
          )}
        </div>
        {aside && (
          <div ref={panelBox} className="xl:sticky xl:top-6 xl:col-span-4">
            {aside}
          </div>
        )}
      </div>
      {question && <ScopeDialog question={question} onClose={() => setQuestion(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Apagar “${removing.title}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const id = removing.id;
            setRemoving(null);
            void run([{ kind: 'deleteEvent', id }]);
          }}
        >
          Ele some também nos celulares.
        </ConfirmDialog>
      )}
    </>
  );
}

/** "Só este", "Este e os próximos" ou "Todos". */
function ScopeDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const [scope, setScope] = useState<Scope>(question.options[0]!);
  return (
    <ConfirmDialog
      title={question.title}
      action="Confirmar"
      danger={false}
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        question.run(scope);
      }}
    >
      {question.options.map((option) => (
        <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 text-on-surface">
          <input type="radio" name="scope" checked={scope === option} onChange={() => setScope(option)} />
          {SCOPE_NAMES[option]}
        </label>
      ))}
      {question.hint && <p className="m-0 text-body-sm text-on-surface-variant">{question.hint}</p>}
    </ConfirmDialog>
  );
}

function EventForm({
  before,
  title,
  people,
  groups,
  tags,
  saving,
  onSave,
  onTags,
  onCancel,
}: {
  before: EventDraft;
  title: string;
  people: Person[];
  groups: Group[];
  tags: Tag[];
  saving: boolean;
  onSave: (draft: EventDraft) => void;
  onTags: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(before);
  const [problem, setProblem] = useState('');
  const change = (fields: Partial<EventDraft>) => {
    setDraft((old) => ({ ...old, ...fields }));
    setProblem('');
  };
  const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);

  /** Mudar o início leva o fim junto, mantendo a duração. */
  function moveStart(fields: Partial<Pick<EventDraft, 'startDate' | 'startTime'>>) {
    const at = (date: string, time: string) => Date.parse(`${date}T${time || '00:00'}:00Z`);
    const next = { ...draft, ...fields };
    const length = at(draft.endDate, draft.endTime) - at(draft.startDate, draft.startTime);
    const end = new Date(at(next.startDate, next.startTime) + length);
    if (Number.isNaN(end.getTime())) return change(fields);
    const iso = end.toISOString();
    change({ ...fields, endDate: iso.slice(0, 10), endTime: iso.slice(11, 16) });
  }

  /** Escolher um grupo põe as pessoas dele e guarda o grupo. */
  function toggleGroup(group: Group) {
    const on = !draft.groupIds.includes(group.id);
    const members = group.member_person_ids ?? [];
    change({
      groupIds: toggle(draft.groupIds, group.id),
      participantIds: on ? [...new Set([...draft.participantIds, ...members])] : draft.participantIds,
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = draftProblem(draft);
    setProblem(wrong);
    if (!wrong) onSave(draft);
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={title} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">{title}</h2>
        <LarTextField
          label="Título"
          value={draft.title}
          maxLength={120}
          required
          autoFocus
          onChange={(event) => change({ title: event.target.value })}
        />
        <LarCheckbox label="Dia todo" checked={draft.allDay} onChange={() => change({ allDay: !draft.allDay })} />
        <div className="grid grid-cols-2 gap-3">
          <LarTextField
            label="Começa"
            type="date"
            required
            value={draft.startDate}
            onChange={(event) => moveStart({ startDate: event.target.value })}
          />
          {!draft.allDay && (
            <LarTextField
              label="Hora do começo"
              type="time"
              required
              value={draft.startTime}
              onChange={(event) => moveStart({ startTime: event.target.value })}
            />
          )}
          <LarTextField
            label="Termina"
            type="date"
            required
            value={draft.endDate}
            className={draft.allDay ? '' : 'col-start-1'}
            onChange={(event) => change({ endDate: event.target.value })}
          />
          {!draft.allDay && (
            <LarTextField
              label="Hora do fim"
              type="time"
              required
              value={draft.endTime}
              onChange={(event) => change({ endTime: event.target.value })}
            />
          )}
        </div>
        {!draft.allDay && myZone() !== HOME_ZONE && (
          <p className="m-0 text-body-sm text-on-surface-variant">Horários de São Paulo.</p>
        )}
        <RepeatFields value={draft.repeat} base={draft.startDate} onChange={(repeat) => change({ repeat })} />
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Quem participa</legend>
          <div className="flex flex-wrap gap-4">
            {people.map((person) => (
              <LarCheckbox
                key={person.id}
                label={shownName(person)}
                checked={draft.participantIds.includes(person.id)}
                onChange={() => change({ participantIds: toggle(draft.participantIds, person.id) })}
              />
            ))}
          </div>
          <p className="m-0 text-body-sm text-on-surface-variant">Ninguém marcado é a família toda.</p>
        </fieldset>
        {groups.length > 0 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-label-lg text-on-surface">Grupos</legend>
            <div className="flex flex-wrap gap-4">
              {groups.map((group) => (
                <LarCheckbox
                  key={group.id}
                  label={group.name}
                  checked={draft.groupIds.includes(group.id)}
                  onChange={() => toggleGroup(group)}
                />
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="flex flex-col gap-1">
          <legend className="text-label-lg text-on-surface">Etiquetas</legend>
          <div className="flex flex-wrap gap-4">
            {tags.map((tag) => (
              <LarCheckbox
                key={tag.id}
                label={tag.name}
                checked={draft.tagIds.includes(tag.id)}
                onChange={() => change({ tagIds: toggle(draft.tagIds, tag.id) })}
              />
            ))}
            <LarButton variant="ghost" onClick={onTags}>
              Criar ou mudar
            </LarButton>
          </div>
        </fieldset>
        <LarTextField
          label="Local"
          value={draft.location}
          maxLength={200}
          onChange={(event) => change({ location: event.target.value })}
        />
        <LarTextArea
          label="Notas"
          value={draft.notes}
          maxLength={4000}
          rows={3}
          onChange={(event) => change({ notes: event.target.value })}
        />
        {problem && <Notice kind="error">{problem}</Notice>}
        <div className="flex items-center gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onCancel}>
            Cancelar
          </LarButton>
        </div>
      </form>
    </LarCard>
  );
}
