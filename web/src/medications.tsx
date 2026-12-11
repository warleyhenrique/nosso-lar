// Remédios e doses na web (F2.4, docs/modulos/saude.md). Sem tela no Stitch: só componentes do kit.
import { useCallback, useEffect, useState } from 'react';
import { HOME_ZONE } from './agenda-rules';
import {
  createDose,
  createMedication,
  deleteDose,
  deleteMedication,
  endMedication,
  listDoses,
  listMedications,
  listReminderAcks,
  listReminders,
  setMedicationRecipients,
  updateMedication,
} from './api';
import type { ApiError, Dose, HealthProfessional, Medication, Person, Reminder, ReminderAck, User } from './api';
import {
  ConfirmDialog,
  DescriptionList,
  FilterChips,
  LarButton,
  LarCard,
  LarCheckbox,
  LarChip,
  LarSelect,
  LarTextField,
  Notice,
  Table,
  TableRow,
  Td,
  Th,
} from './components';
import type { ChipTone } from './components';
import {
  doseState,
  doubleText,
  draftOfMedication,
  intervalWarning,
  isOver,
  lastTaken,
  medicationChanges,
  medicationCreate,
  medicationMoments,
  medicationProblem,
  NO_DOSES,
  NO_ENDED,
  NO_MEDICATIONS,
  canMark,
  dosesAt,
  medicationRecipients,
} from './medication-rules';
import type { MedicationDraft, Moment } from './medication-rules';
import { OFFLINE } from './messages';
import { shownName } from './people';
import { addDays, instantOf, wallOf } from './recurrence';
import { dueText, homeToday } from './task-rules';
import { Recipients } from './warn-fields';

const GONE = 'Isso já não existe. A tela foi atualizada.';
/** Toda a história: o aviso de apagar diz quantas doses vão junto. */
const FROM_START = '2000-01-01';
const HISTORY_DAYS = 30;

type RunFn = (action: () => Promise<ApiError | null | undefined>) => Promise<boolean>;

interface Data {
  medications: Medication[];
  reminders: Reminder[];
  acks: ReminderAck[];
}

const clock = (instant: string) => wallOf(instant, HOME_ZONE).time;
const brDate = (date: string) => date.split('-').reverse().join('/');

const periodText = (medication: Medication) =>
  medication.continuous
    ? `Desde ${brDate(medication.starts_on)}, uso contínuo`
    : `De ${brDate(medication.starts_on)} a ${brDate(medication.ends_on ?? medication.starts_on)}`;

const scheduleText = (medication: Medication) =>
  medication.as_needed
    ? `Se precisar${medication.min_interval_hours ? `, de ${medication.min_interval_hours} em ${medication.min_interval_hours} horas` : ''}`
    : medication.times.join(', ');

/** O próximo horário que ainda não passou. */
function nextMoment(medication: Medication, now: Date): Moment | undefined {
  if (medication.ended_at) return undefined;
  const to = new Date(now.getTime() + 8 * 86_400_000).toISOString();
  return medicationMoments(medication, now.toISOString(), to, HOME_ZONE).find((one) => Date.parse(one.at) > now.getTime());
}

export function MedicationsTab({
  person,
  people,
  users,
  professionals,
  me,
  open,
  fail,
  onProblem,
}: {
  person: Person;
  people: Person[];
  users: User[];
  professionals: HealthProfessional[];
  me: string;
  /** Vindo de Lembretes: o remédio a abrir. */
  open?: string;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [filter, setFilter] = useState('use');
  const [chosen, setChosen] = useState<string | null>(open ?? null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Sobe a cada gravação, para o detalhe buscar as doses de novo. */
  const [version, setVersion] = useState(0);
  const name = shownName(person);

  const load = useCallback(async (background = false) => {
    try {
      const [medications, reminders, acks] = await Promise.all([
        listMedications(person.id, background),
        listReminders(),
        listReminderAcks(),
      ]);
      const problem = medications.error ?? reminders.error ?? acks.error;
      if (problem) return fail(problem);
      setData({ medications: medications.data!, reminders: reminders.data!, acks: acks.data! });
    } catch {
      onProblem(OFFLINE);
    }
  }, [person.id, fail, onProblem]);

  useEffect(() => {
    void load();
    // Outro celular pode ter dado a dose: ao voltar para a aba, busca de novo, sem renovar a trava.
    const refresh = () => {
      void load(true).then(() => setVersion((count) => count + 1));
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  const run: RunFn = async (action) => {
    setSaving(true);
    onProblem('');
    let ok = false;
    try {
      const problem = await action();
      await load();
      setVersion((count) => count + 1);
      if (problem) fail(problem);
      else ok = true;
    } catch {
      onProblem(OFFLINE);
    }
    setSaving(false);
    return ok;
  };

  if (!data) return null;
  const now = new Date();
  const today = homeToday(now);
  const shown = data.medications.filter((one) => isOver(one, today) === (filter === 'ended'));
  const selected = data.medications.find((one) => one.id === chosen);
  const edited = data.medications.find((one) => one.id === editing);
  // Só quem vê a saúde pode ser avisado (ADR 0019).
  const allowed = medicationRecipients(person, users, me);

  return (
    <div className="flex flex-col gap-4">
      {chosen && !selected && <Notice kind="info">{GONE}</Notice>}
      <LarCard padding="lg" aria-label="Remédios">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 font-display text-title-md text-on-surface">Remédios</h3>
            <LarButton size="sm" variant="secondary" icon="add" onClick={() => setEditing('new')}>
              Registrar remédio
            </LarButton>
          </div>
          <FilterChips
            label="Remédios"
            options={[
              { value: 'use', label: 'Em uso' },
              { value: 'ended', label: 'Encerrados' },
            ]}
            value={filter}
            onChange={setFilter}
          />
          {!shown.length ? (
            <p className="m-0 text-body-md text-on-surface-variant">
              {filter === 'ended' ? NO_ENDED : NO_MEDICATIONS}
            </p>
          ) : (
            <Table
              label={`Remédios de ${name}`}
              head={
                <>
                  <Th>Remédio</Th>
                  <Th>Dose</Th>
                  <Th>Horários</Th>
                  <Th>Próxima</Th>
                </>
              }
            >
              {shown.map((one) => {
                const next = filter === 'use' ? nextMoment(one, now) : undefined;
                const wall = next && wallOf(next.at, HOME_ZONE);
                return (
                  <TableRow
                    key={one.id}
                    selected={chosen === one.id}
                    onSelect={() => {
                      setChosen(one.id);
                      setEditing(null);
                    }}
                  >
                    <Td>{one.name}</Td>
                    <Td>{one.dose ?? '—'}</Td>
                    <Td>{scheduleText(one)}</Td>
                    <Td>{wall ? <LarChip tone="info">{dueText(wall.date, wall.time, now)}</LarChip> : '—'}</Td>
                  </TableRow>
                );
              })}
            </Table>
          )}
        </div>
      </LarCard>
      {(editing === 'new' || edited) && (
        <MedicationForm
          key={editing}
          item={edited ?? null}
          person={person}
          people={people}
          allowed={allowed}
          professionals={professionals}
          me={me}
          today={today}
          saving={saving}
          run={run}
          onProblem={onProblem}
          onClose={() => setEditing(null)}
        />
      )}
      {selected && !editing && (
        <MedicationDetail
          key={selected.id}
          item={selected}
          version={version}
          reminder={data.reminders.find((one) => one.origin === 'medication' && one.linked_id === selected.id)}
          acks={data.acks}
          people={people}
          users={users}
          professionals={professionals}
          me={me}
          now={now}
          saving={saving}
          run={run}
          fail={fail}
          onProblem={onProblem}
          onEdit={() => setEditing(selected.id)}
          onClose={() => setChosen(null)}
        />
      )}
    </div>
  );
}

function MedicationDetail({
  item,
  version,
  reminder,
  acks,
  people,
  users,
  professionals,
  me,
  now,
  saving,
  run,
  fail,
  onProblem,
  onEdit,
  onClose,
}: {
  item: Medication;
  version: number;
  reminder: Reminder | undefined;
  acks: ReminderAck[];
  people: Person[];
  users: User[];
  professionals: HealthProfessional[];
  me: string;
  now: Date;
  saving: boolean;
  run: RunFn;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [removing, setRemoving] = useState(false);
  const [ending, setEnding] = useState(false);
  /** O aviso de dose antes do intervalo mínimo, esperando confirmação. */
  const [early, setEarly] = useState('');
  const [erasing, setErasing] = useState<Dose | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const result = await listDoses(item.id, false, FROM_START);
        if (!alive) return;
        if (result.error) return fail(result.error);
        setDoses(result.data);
      } catch {
        onProblem(OFFLINE);
      }
    })();
    return () => {
      alive = false;
    };
  }, [item.id, version, fail, onProblem]);

  const nameOf = (userId: string | undefined) => {
    if (userId === me) return 'Você';
    const person = people.find((one) => one.id === users.find((user) => user.id === userId)?.person_id);
    return person ? shownName(person) : 'Outra pessoa';
  };

  if (!doses) return null;
  const today = homeToday(now);
  const todays = medicationMoments(item, instantOf(today, '00:00', HOME_ZONE), instantOf(today, '23:59', HOME_ZONE), HOME_ZONE)
    .filter((one) => one.date === today);
  const since = addDays(today, -HISTORY_DAYS);
  const days = new Map<string, Dose[]>();
  for (const dose of [...doses].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const day = wallOf(dose.scheduled_at ?? dose.at, HOME_ZONE).date;
    if (day >= since) days.set(day, [...(days.get(day) ?? []), dose]);
  }
  const professional = professionals.find((one) => one.id === item.prescribed_by_id);
  const last = lastTaken(doses, item.id);
  const give = () => run(() => createDose({ medication_id: item.id, status: 'taken' }));

  /** As doses de agora, e não as de quando a tela abriu: é o que evita dose dobrada. */
  const freshDoses = async (): Promise<Dose[] | null> => {
    try {
      const result = await listDoses(item.id, false, FROM_START);
      if (result.error) {
        fail(result.error);
        return null;
      }
      setDoses(result.data);
      return result.data;
    } catch {
      onProblem(OFFLINE);
      return null;
    }
  };

  const mark = async (key: string, status: 'taken' | 'skipped') => {
    const fresh = await freshDoses();
    if (!fresh) return;
    // Já registrada por outro: a tela se atualiza e mostra quem.
    if (dosesAt(fresh, item.id, key).some((dose) => dose.status !== 'missed')) return;
    await run(() => createDose({ medication_id: item.id, scheduled_at: key, status }));
  };

  const giveNow = async () => {
    const fresh = await freshDoses();
    if (!fresh) return;
    const warning = intervalWarning(item, fresh, new Date());
    if (warning) setEarly(warning);
    else await give();
  };

  const row = (moment: Moment) => {
    const { state, taken } = doseState(doses, acks, item.id, reminder?.id, moment.key, now);
    const time = clock(moment.key);
    const chips: Record<typeof state, { tone: ChipTone; text: string }> = {
      taken: { tone: 'success', text: taken[0] ? `Tomada às ${clock(taken[0].at)} por ${nameOf(taken[0].by_user_id)}` : '' },
      skipped: { tone: 'info', text: 'Não tomou' },
      done: { tone: 'success', text: 'Feita' },
      missed: { tone: 'error', text: `Dose das ${time} esquecida` },
      open: { tone: 'warning', text: 'Por tomar' },
    };
    const double = doubleText(moment.key, taken, nameOf);
    return (
      <li key={moment.key} className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-body-lg text-on-surface">{time}</span>
          <LarChip tone={chips[state].tone} icon={state === 'missed' ? 'attention' : undefined}>
            {chips[state].text}
          </LarChip>
          {(state === 'open' || state === 'missed') && canMark(moment.key, now) && (
            <span className="flex gap-2">
              <LarButton size="sm" disabled={saving} onClick={() => void mark(moment.key, 'taken')}>
                Tomei
              </LarButton>
              <LarButton size="sm" variant="ghost" disabled={saving} onClick={() => void mark(moment.key, 'skipped')}>
                Não tomou
              </LarButton>
            </span>
          )}
        </div>
        {double && <Notice kind="attention">{double}</Notice>}
      </li>
    );
  };

  const historyLine = (dose: Dose) => {
    const at = clock(dose.at);
    const slot = dose.scheduled_at ? `${clock(dose.scheduled_at)} · ` : '';
    if (dose.status === 'missed') return `${slot}Esquecida`;
    if (dose.status === 'skipped') return `${slot}Não tomou (${nameOf(dose.by_user_id)})`;
    return `${slot}Tomada às ${at} por ${nameOf(dose.by_user_id)}`;
  };

  return (
    <LarCard padding="lg" aria-label={item.name}>
      <div className="flex flex-col gap-4">
        <h3 className="m-0 font-display text-headline-sm text-on-surface">{item.name}</h3>
        <DescriptionList
          items={[
            { term: 'Dose', detail: item.dose ?? '—' },
            { term: 'Horários', detail: scheduleText(item) },
            { term: 'Período', detail: periodText(item) },
            { term: 'Quem receitou', detail: professional?.name ?? '—' },
            {
              term: 'Avisados',
              detail: item.recipient_user_ids?.map(nameOf).join(', ') || '—',
            },
          ]}
        />
        {item.as_needed && !isOver(item, today) && (
          <div className="flex flex-wrap items-center gap-3">
            <LarButton disabled={saving} onClick={() => void giveNow()}>
              Dei uma dose agora
            </LarButton>
            {last && (
              <span className="text-body-md text-on-surface-variant">
                Última: {dueText(wallOf(last.at, HOME_ZONE).date, clock(last.at), now)}
              </span>
            )}
          </div>
        )}
        {todays.length > 0 && (
          <section aria-label="Doses de hoje" className="flex flex-col gap-2">
            <h4 className="m-0 font-display text-title-md text-on-surface">Doses de hoje</h4>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">{todays.map(row)}</ul>
          </section>
        )}
        <section aria-label="Histórico" className="flex flex-col gap-2">
          <h4 className="m-0 font-display text-title-md text-on-surface">Histórico</h4>
          {!days.size ? (
            <p className="m-0 text-body-md text-on-surface-variant">{NO_DOSES}</p>
          ) : (
            [...days]
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([day, list]) => (
                <div key={day} className="flex flex-col gap-1">
                  <span className="text-label-lg text-on-surface">{brDate(day)}</span>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {list.map((dose) => (
                      <li key={dose.id} className="flex flex-wrap items-center gap-2">
                        <span className="text-body-md text-on-surface">{historyLine(dose)}</span>
                        <LarButton size="sm" variant="ghost" onClick={() => setErasing(dose)}>
                          Apagar registro
                        </LarButton>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
          )}
        </section>
        <div className="flex flex-wrap gap-2">
          <LarButton variant="secondary" onClick={onEdit}>
            Editar
          </LarButton>
          {!isOver(item, today) && (
            <LarButton variant="secondary" disabled={saving} onClick={() => setEnding(true)}>
              Encerrar
            </LarButton>
          )}
          <LarButton variant="ghost" onClick={() => setRemoving(true)}>
            Apagar
          </LarButton>
          <LarButton variant="ghost" onClick={onClose}>
            Fechar
          </LarButton>
        </div>
      </div>
      {early && (
        <ConfirmDialog
          title="Dar outra dose agora?"
          action="Dei mesmo assim"
          danger={false}
          disabled={saving}
          onCancel={() => setEarly('')}
          onConfirm={() => {
            setEarly('');
            void give();
          }}
        >
          {early}
        </ConfirmDialog>
      )}
      {ending && (
        <ConfirmDialog
          title={`Encerrar “${item.name}”?`}
          action="Encerrar"
          danger={false}
          disabled={saving}
          onCancel={() => setEnding(false)}
          onConfirm={() => {
            setEnding(false);
            void run(async () => (await endMedication(item.id)).error ?? null);
          }}
        >
          Os próximos horários deixam de tocar. O histórico fica.
        </ConfirmDialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Apagar “${item.name}”?`}
          action="Apagar"
          disabled={saving}
          onCancel={() => setRemoving(false)}
          onConfirm={() => {
            setRemoving(false);
            void run(() => deleteMedication(item.id)).then((ok) => ok && onClose());
          }}
        >
          {doses.length === 1 ? 'Apaga também 1 dose registrada' : `Apaga também as ${doses.length} doses registradas`}. Para guardar o histórico, use Encerrar.
        </ConfirmDialog>
      )}
      {erasing && (
        <ConfirmDialog
          title="Apagar o registro?"
          action="Apagar"
          disabled={saving}
          onCancel={() => setErasing(null)}
          onConfirm={() => {
            const id = erasing.id;
            setErasing(null);
            void run(() => deleteDose(id));
          }}
        >
          O registro some do histórico. O alarme que já parou não volta a tocar.
        </ConfirmDialog>
      )}
    </LarCard>
  );
}

function MedicationForm({
  item,
  person,
  people,
  allowed,
  professionals,
  me,
  today,
  saving,
  run,
  onProblem,
  onClose,
}: {
  item: Medication | null;
  person: Person;
  people: Person[];
  allowed: User[];
  professionals: HealthProfessional[];
  me: string;
  today: string;
  saving: boolean;
  run: RunFn;
  onProblem: (message: string) => void;
  onClose: () => void;
}) {
  const [before] = useState(() =>
    draftOfMedication(
      item,
      today,
      allowed.filter((user) => user.active !== false).map((user) => user.id),
    ),
  );
  const [draft, setDraft] = useState<MedicationDraft>(before);
  const [problem, setProblem] = useState('');
  const change = (fields: Partial<MedicationDraft>) => {
    setDraft((old) => ({ ...old, ...fields }));
    setProblem('');
  };
  const heading = item ? 'Editar remédio' : 'Registrar remédio';

  const save = () =>
    run(async () => {
      if (!item) return (await createMedication(medicationCreate(person.id, draft))).error ?? null;
      const changes = medicationChanges(before, draft);
      if (Object.keys(changes).length) {
        const result = await updateMedication(item.id, changes);
        if (result.error) return result.error;
      }
      const same = [...before.recipients].sort().join() === [...draft.recipients].sort().join();
      return same ? null : setMedicationRecipients(item.id, draft.recipients);
    });

  return (
    <LarCard padding="lg">
      <form
        className="flex flex-col gap-3"
        aria-label={heading}
        onSubmit={async (event) => {
          event.preventDefault();
          const wrong = medicationProblem(draft);
          setProblem(wrong);
          if (wrong) return;
          onProblem('');
          if (await save()) onClose();
        }}
      >
        <h3 className="m-0 font-display text-headline-sm text-on-surface">{heading}</h3>
        <LarTextField label="Remédio" value={draft.name} maxLength={60} onChange={(event) => change({ name: event.target.value })} />
        <LarTextField
          label="Dose (opcional)"
          hint="Como está na receita: 250 mg, 5 ml"
          value={draft.dose}
          maxLength={60}
          onChange={(event) => change({ dose: event.target.value })}
        />
        <LarCheckbox label="Se precisar (sem horário fixo)" checked={draft.asNeeded} onChange={() => change({ asNeeded: !draft.asNeeded })} />
        {draft.asNeeded ? (
          <LarTextField
            label="Intervalo mínimo em horas (opcional)"
            type="number"
            min={1}
            max={72}
            value={draft.interval}
            onChange={(event) => change({ interval: event.target.value })}
          />
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-label-lg text-on-surface">Horários</legend>
            {draft.times.map((time, i) => (
              <div key={i} className="flex items-end gap-2">
                <LarTextField
                  label={`Horário ${i + 1}`}
                  type="time"
                  value={time}
                  onChange={(event) => change({ times: draft.times.map((one, at) => (at === i ? event.target.value : one)) })}
                />
                {draft.times.length > 1 && (
                  <LarButton variant="ghost" onClick={() => change({ times: draft.times.filter((_, at) => at !== i) })}>
                    Tirar
                  </LarButton>
                )}
              </div>
            ))}
            {draft.times.length < 12 && (
              <div>
                <LarButton size="sm" variant="secondary" icon="add" onClick={() => change({ times: [...draft.times, ''] })}>
                  Outro horário
                </LarButton>
              </div>
            )}
          </fieldset>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarTextField label="Começa em" type="date" value={draft.startsOn} onChange={(event) => change({ startsOn: event.target.value })} />
          {!draft.continuous && (
            <LarTextField label="Termina em" type="date" value={draft.endsOn} onChange={(event) => change({ endsOn: event.target.value })} />
          )}
        </div>
        <LarCheckbox label="Uso contínuo" checked={draft.continuous} onChange={() => change({ continuous: !draft.continuous })} />
        <LarSelect label="Quem receitou (opcional)" value={draft.prescribedBy} onChange={(event) => change({ prescribedBy: event.target.value })}>
          <option value="">Ninguém</option>
          {professionals.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </LarSelect>
        <Recipients users={allowed} people={people} me={me} chosen={draft.recipients} onChange={(recipients) => change({ recipients })} />
        {problem && <Notice kind="error">{problem}</Notice>}
        <div className="flex gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onClose}>
            Cancelar
          </LarButton>
        </div>
      </form>
    </LarCard>
  );
}

/**
 * Os remédios por trás dos lembretes de remédio, para Lembretes. São saúde: com a trava vencida
 * (`locked`), o resto da tela continua.
 */
export async function warnedMedications(
  reminders: Reminder[],
): Promise<{ medications: Medication[]; doses: Dose[]; locked: boolean; problem?: ApiError }> {
  const ids = reminders.flatMap((one) =>
    one.origin === 'medication' && one.subject_person_id ? [one.subject_person_id] : [],
  );
  const lists = await Promise.all([...new Set(ids)].map((personId) => listMedications(personId, true)));
  const medications = lists.flatMap((one) => one.data ?? []);
  const doses = await Promise.all(medications.map((one) => listDoses(one.id, true)));
  const errors = [...lists, ...doses].flatMap((one) => one.error ?? []);
  return {
    medications,
    doses: doses.flatMap((one) => one.data ?? []),
    locked: errors.some((one) => one.error === 'health_locked'),
    // Quem deixou de ver a saúde de alguém recebe 404: o lembrete só sai da lista.
    problem: errors.find((one) => one.error !== 'health_locked' && one.error !== 'not_found'),
  };
}
