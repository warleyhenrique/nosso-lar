// Consultas e exames na web (F2.2, docs/modulos/saude.md). Sem tela no Stitch: só componentes do kit.
import { useCallback, useEffect, useState } from 'react';
import {
  createAppointment,
  createAttachment,
  createExam,
  deleteAppointment,
  deleteAttachment,
  deleteExam,
  getExamAccessLog,
  listAppointments,
  listAttachments,
  listExams,
  updateAppointment,
  updateAttachment,
  updateExam,
} from './api';
import type { ApiError, Appointment, Attachment, Exam, HealthProfessional, Person, User } from './api';
import {
  ConfirmDialog,
  LarButton,
  LarCard,
  LarChip,
  LarSelect,
  LarTextArea,
  LarTextField,
  Notice,
  Table,
  TableGroup,
  TableRow,
  Td,
  Th,
} from './components';
import { AccessLog, FileButton, FileViewer, send, Thumb } from './document-files';
import { fileLabel } from './file-rules';
import { errorMessage, OFFLINE } from './messages';
import { shownName } from './people';
import {
  appointmentChanges,
  appointmentCreate,
  appointmentDraftOf,
  appointmentProblem,
  EXAM_STATUS_NAMES,
  examChanges,
  examCreate,
  examDraftOf,
  examProblem,
  examsByStatus,
  newAppointmentDraft,
  newExamDraft,
  noAppointments,
  noExams,
  RESULT_ASKED,
  requestedChip,
  requestedDays,
  splitAppointments,
  whenOf,
} from './visit-rules';
import type { AppointmentDraft, ExamDraft, VisitTarget } from './visit-rules';

const GONE = 'Isso já não existe. A tela foi atualizada.';

type Editing = { kind: 'appointment'; id: string | 'new' } | { kind: 'exam'; id: string | 'new' } | null;

export function VisitsTab({
  person,
  professionals,
  users,
  people,
  fail,
  onProblem,
  onExpired,
  open,
}: {
  person: Person;
  professionals: HealthProfessional[];
  users: User[];
  people: Person[];
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  /** Pedido da agenda: abre a consulta ou o exame. */
  open?: VisitTarget;
}) {
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [editing, setEditing] = useState<Editing>(
    open && open.personId === person.id && (open.kind === 'appointment' || open.kind === 'exam') ? { kind: open.kind, id: open.id } : null,
  );
  const [saving, setSaving] = useState(false);
  const name = shownName(person);

  const load = useCallback(async () => {
    try {
      const [first, second] = await Promise.all([listAppointments(person.id), listExams(person.id)]);
      const problem = first.error ?? second.error;
      if (problem) return fail(problem);
      setAppointments(first.data!);
      setExams(second.data!);
    } catch {
      onProblem(OFFLINE);
    }
  }, [person.id, fail, onProblem]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null | undefined>): Promise<boolean> {
    setSaving(true);
    onProblem('');
    let ok = false;
    try {
      const problem = await action();
      await load();
      if (problem) fail(problem);
      else ok = true;
    } catch {
      onProblem(OFFLINE);
    }
    setSaving(false);
    return ok;
  }

  if (!appointments || !exams) return null;
  const now = new Date();
  const { upcoming, past } = splitAppointments(appointments, now);
  const professionalName = (id?: string) => professionals.find((one) => one.id === id)?.name ?? '—';
  const appointment = editing?.kind === 'appointment' && editing.id !== 'new' ? appointments.find((one) => one.id === editing.id) : undefined;
  const exam = editing?.kind === 'exam' && editing.id !== 'new' ? exams.find((one) => one.id === editing.id) : undefined;
  const missing = editing && editing.id !== 'new' && !appointment && !exam;

  const appointmentRows = (list: Appointment[]) =>
    list.map((one) => (
      <TableRow key={one.id} selected={editing?.kind === 'appointment' && editing.id === one.id} onSelect={() => setEditing({ kind: 'appointment', id: one.id })}>
        <Td>{whenOf(one.starts_at)}</Td>
        <Td>{professionalName(one.professional_id)}</Td>
        <Td>{one.reason ?? '—'}</Td>
      </TableRow>
    ));

  return (
    <div className="flex flex-col gap-6">
      {missing && <Notice kind="info">{GONE}</Notice>}
      <LarCard padding="lg" aria-label="Consultas">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 font-display text-title-md text-on-surface">Consultas</h3>
            <LarButton size="sm" variant="secondary" icon="add" onClick={() => setEditing({ kind: 'appointment', id: 'new' })}>
              Nova consulta
            </LarButton>
          </div>
          {!appointments.length ? (
            <p className="m-0 text-body-md text-on-surface-variant">{noAppointments(name)}</p>
          ) : (
            <Table
              label={`Consultas de ${name}`}
              grouped
              head={
                <>
                  <Th>Quando</Th>
                  <Th>Profissional</Th>
                  <Th>Motivo</Th>
                </>
              }
            >
              {upcoming.length > 0 && (
                <TableGroup title="Próximas" columns={3}>
                  {appointmentRows(upcoming)}
                </TableGroup>
              )}
              {past.length > 0 && (
                <TableGroup title="Histórico" columns={3}>
                  {appointmentRows(past)}
                </TableGroup>
              )}
            </Table>
          )}
          {editing?.kind === 'appointment' && (editing.id === 'new' || appointment) && (
            <AppointmentForm
              key={editing.id}
              item={appointment ?? null}
              person={person}
              professionals={professionals}
              exams={exams}
              saving={saving}
              fail={fail}
              onProblem={onProblem}
              onExpired={onExpired}
              onClose={() => setEditing(null)}
              run={run}
              onRemoved={() => setEditing(null)}
            />
          )}
        </div>
      </LarCard>
      <LarCard padding="lg" aria-label="Exames">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 font-display text-title-md text-on-surface">Exames</h3>
            <LarButton size="sm" variant="secondary" icon="add" onClick={() => setEditing({ kind: 'exam', id: 'new' })}>
              Novo exame
            </LarButton>
          </div>
          {!exams.length ? (
            <p className="m-0 text-body-md text-on-surface-variant">{noExams(name)}</p>
          ) : (
            <Table
              label={`Exames de ${name}`}
              grouped
              head={
                <>
                  <Th>Exame</Th>
                  <Th>Quando</Th>
                  <Th>Situação</Th>
                </>
              }
            >
              {examsByStatus(exams).map((group) => (
                <TableGroup key={group.status} title={EXAM_STATUS_NAMES[group.status]} columns={3}>
                  {group.exams.map((one) => {
                    const days = requestedDays(one, now);
                    return (
                      <TableRow key={one.id} selected={editing?.kind === 'exam' && editing.id === one.id} onSelect={() => setEditing({ kind: 'exam', id: one.id })}>
                        <Td>{one.name}</Td>
                        <Td>{one.scheduled_at ? whenOf(one.scheduled_at) : '—'}</Td>
                        <Td>{days !== null ? <LarChip tone="warning">{requestedChip(days)}</LarChip> : EXAM_STATUS_NAMES[one.status]}</Td>
                      </TableRow>
                    );
                  })}
                </TableGroup>
              ))}
            </Table>
          )}
          {editing?.kind === 'exam' && (editing.id === 'new' || exam) && (
            <ExamForm
              key={editing.id}
              item={exam ?? null}
              person={person}
              professionals={professionals}
              appointments={appointments}
              users={users}
              people={people}
              saving={saving}
              fail={fail}
              onProblem={onProblem}
              onExpired={onExpired}
              onClose={() => setEditing(null)}
              run={run}
            />
          )}
        </div>
      </LarCard>
    </div>
  );
}

type RunFn = (action: () => Promise<ApiError | null | undefined>) => Promise<boolean>;

function ProfessionalSelect({
  label,
  value,
  professionals,
  onChange,
}: {
  label: string;
  value: string;
  professionals: HealthProfessional[];
  onChange: (id: string) => void;
}) {
  return (
    <LarSelect label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Nenhum</option>
      {professionals.map((one) => (
        <option key={one.id} value={one.id}>
          {one.specialty ? `${one.name} · ${one.specialty}` : one.name}
        </option>
      ))}
    </LarSelect>
  );
}

function AppointmentForm({
  item,
  person,
  professionals,
  exams,
  saving,
  fail,
  onProblem,
  onExpired,
  onClose,
  onRemoved,
  run,
}: {
  item: Appointment | null;
  person: Person;
  professionals: HealthProfessional[];
  exams: Exam[];
  saving: boolean;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  onClose: () => void;
  onRemoved: () => void;
  run: RunFn;
}) {
  const [before] = useState<AppointmentDraft>(() => (item ? appointmentDraftOf(item) : newAppointmentDraft(person.id, new Date())));
  const [draft, setDraft] = useState(before);
  const [removing, setRemoving] = useState(false);
  const set = (change: Partial<AppointmentDraft>) => setDraft((current) => ({ ...current, ...change }));
  const problem = appointmentProblem(draft);
  const linked = item ? exams.filter((one) => one.appointment_id === item.id) : [];

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-surface-container p-4">
      <form
        className="flex flex-col gap-3"
        aria-label={item ? 'Editar consulta' : 'Nova consulta'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (problem) return onProblem(problem);
          const done = await run(async () => {
            if (!item) return (await createAppointment(appointmentCreate(draft))).error ?? null;
            const changes = appointmentChanges(before, draft);
            return Object.keys(changes).length ? ((await updateAppointment(item.id, changes)).error ?? null) : null;
          });
          if (done) onClose();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <LarTextField label="Dia" type="date" value={draft.date} onChange={(event) => set({ date: event.target.value })} />
          <LarTextField label="Hora" type="time" value={draft.time} onChange={(event) => set({ time: event.target.value })} />
        </div>
        <ProfessionalSelect label="Profissional" value={draft.professionalId} professionals={professionals} onChange={(id) => set({ professionalId: id })} />
        <LarTextField label="Motivo" value={draft.reason} maxLength={200} onChange={(event) => set({ reason: event.target.value })} />
        <LarTextArea label="Anotações" rows={3} maxLength={4000} value={draft.notes} onChange={(event) => set({ notes: event.target.value })} />
        <p className="m-0 text-body-sm text-on-surface-variant">
          Consulta futura vira um evento de 60 minutos na agenda, sem o motivo nem as anotações.
        </p>
        <div className="flex flex-wrap gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onClose}>
            Cancelar
          </LarButton>
          {item && (
            <LarButton variant="ghost" onClick={() => setRemoving(true)}>
              Apagar consulta
            </LarButton>
          )}
        </div>
      </form>
      {item && (
        <>
          <VisitFiles ownerKind="appointment" ownerId={item.id} fail={fail} onProblem={onProblem} onExpired={onExpired} />
          {linked.length > 0 && (
            <p className="m-0 text-body-sm text-on-surface-variant">Exames desta consulta: {linked.map((one) => one.name).join(', ')}.</p>
          )}
        </>
      )}
      {removing && (
        <ConfirmDialog
          title="Apagar a consulta?"
          action="Apagar"
          disabled={saving}
          onCancel={() => setRemoving(false)}
          onConfirm={async () => {
            setRemoving(false);
            if (await run(() => deleteAppointment(item!.id))) onRemoved();
          }}
        >
          A consulta, o evento da agenda, os lembretes dele e os arquivos somem. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </div>
  );
}

function ExamForm({
  item,
  person,
  professionals,
  appointments,
  users,
  people,
  saving,
  fail,
  onProblem,
  onExpired,
  onClose,
  run,
}: {
  item: Exam | null;
  person: Person;
  professionals: HealthProfessional[];
  appointments: Appointment[];
  users: User[];
  people: Person[];
  saving: boolean;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  onClose: () => void;
  run: RunFn;
}) {
  const [before] = useState<ExamDraft>(() => (item ? examDraftOf(item) : newExamDraft(person.id)));
  const [draft, setDraft] = useState(before);
  const [removing, setRemoving] = useState(false);
  const set = (change: Partial<ExamDraft>) => setDraft((current) => ({ ...current, ...change }));
  const problem = examProblem(draft);
  const withDate = draft.status !== 'requested';

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-surface-container p-4">
      <form
        className="flex flex-col gap-3"
        aria-label={item ? 'Editar exame' : 'Novo exame'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (problem) return onProblem(problem);
          const done = await run(async () => {
            if (!item) return (await createExam(examCreate(draft))).error ?? null;
            const changes = examChanges(before, draft);
            return Object.keys(changes).length ? ((await updateExam(item.id, changes)).error ?? null) : null;
          });
          if (done) onClose();
        }}
      >
        <LarTextField label="Nome do exame" value={draft.name} maxLength={120} onChange={(event) => set({ name: event.target.value })} />
        <LarSelect label="Situação" value={draft.status} onChange={(event) => set({ status: event.target.value as ExamDraft['status'] })}>
          {Object.entries(EXAM_STATUS_NAMES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </LarSelect>
        {withDate && (
          <div className="grid gap-3 sm:grid-cols-2">
            <LarTextField label="Dia do exame" type="date" value={draft.date} onChange={(event) => set({ date: event.target.value })} />
            <LarTextField label="Hora" type="time" value={draft.time} onChange={(event) => set({ time: event.target.value })} />
          </div>
        )}
        <LarTextField label="Pedido em" type="date" value={draft.requestedOn} onChange={(event) => set({ requestedOn: event.target.value })} />
        <ProfessionalSelect label="Quem pediu" value={draft.professionalId} professionals={professionals} onChange={(id) => set({ professionalId: id })} />
        <LarSelect label="Consulta de origem" value={draft.appointmentId} onChange={(event) => set({ appointmentId: event.target.value })}>
          <option value="">Nenhuma</option>
          {appointments.map((one) => (
            <option key={one.id} value={one.id}>
              {whenOf(one.starts_at)}
            </option>
          ))}
        </LarSelect>
        <LarTextField label="Laboratório" value={draft.lab} maxLength={120} onChange={(event) => set({ lab: event.target.value })} />
        <div className="flex flex-wrap gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onClose}>
            Cancelar
          </LarButton>
          {item && (
            <LarButton variant="ghost" onClick={() => setRemoving(true)}>
              Apagar exame
            </LarButton>
          )}
        </div>
      </form>
      {item ? (
        <>
          <VisitFiles
            ownerKind="exam"
            ownerId={item.id}
            fail={fail}
            onProblem={onProblem}
            onExpired={onExpired}
            askResult={item.status !== 'result_received' ? () => run(async () => (await updateExam(item.id, { status: 'result_received' })).error ?? null) : undefined}
          />
          <AccessLog documentId={item.id} users={users} people={people} onExpired={onExpired} load={getExamAccessLog} onLocked={() => fail({ error: 'health_locked' } as ApiError)} />
        </>
      ) : (
        <p className="m-0 text-body-sm text-on-surface-variant">Salve o exame para anexar o resultado.</p>
      )}
      {removing && (
        <ConfirmDialog
          title="Apagar o exame?"
          action="Apagar"
          disabled={saving}
          onCancel={() => setRemoving(false)}
          onConfirm={async () => {
            setRemoving(false);
            if (await run(() => deleteExam(item!.id))) onClose();
          }}
        >
          O exame, o evento da agenda e os arquivos somem. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Os arquivos de uma consulta ou de um exame. Abrir um resultado de exame entra no "Quem abriu". */
export function VisitFiles({
  ownerKind,
  ownerId,
  fail,
  onProblem,
  onExpired,
  askResult,
}: {
  ownerKind: 'appointment' | 'exam' | 'vaccination';
  ownerId: string;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  /** Só no exame: depois de anexar, oferece marcar "Resultado recebido". */
  askResult?: () => Promise<boolean>;
}) {
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const [opened, setOpened] = useState<Attachment | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await listAttachments(ownerId);
      if (result.error) return fail(result.error);
      setFiles(result.data.filter((one) => one.owner_id === ownerId).sort((a, b) => a.position - b.position));
    } catch {
      onProblem(OFFLINE);
    }
  }, [ownerId, fail, onProblem]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(chosen: File[]) {
    setBusy(true);
    onProblem('');
    let added = false;
    try {
      for (const file of chosen) {
        const sent = await send(file);
        if ('message' in sent) {
          onProblem(`${file.name}: ${sent.message}`);
          break;
        }
        if ('error' in sent) {
          fail(sent.error);
          break;
        }
        const result = await createAttachment({ owner_kind: ownerKind, owner_id: ownerId, ...sent });
        if (result.error) {
          onProblem(errorMessage(result.error));
          break;
        }
        added = true;
      }
    } catch {
      onProblem(OFFLINE);
    }
    await load();
    setBusy(false);
    if (added && askResult) setAsking(true);
  }

  async function replace(file: Attachment, chosen: File) {
    setBusy(true);
    try {
      const sent = await send(chosen);
      if ('message' in sent) onProblem(sent.message);
      else if ('error' in sent) fail(sent.error);
      else {
        const problem = await updateAttachment(file.id, { blob_id: sent.blob_id });
        if (problem) onProblem(errorMessage(problem));
      }
    } catch {
      onProblem(OFFLINE);
    }
    await load();
    setBusy(false);
  }

  if (!files) return null;
  return (
    <section aria-label="Arquivos" className="flex flex-col gap-3">
      <h3 className="m-0 font-display text-title-md text-on-surface">{ownerKind === 'exam' ? 'Resultado' : ownerKind === 'vaccination' ? 'Comprovante' : 'Arquivos'}</h3>
      {!files.length && (
        <p className="m-0 text-body-md text-on-surface-variant">
          {ownerKind === 'exam'
            ? 'Nenhum resultado anexado. PDF, JPG ou PNG.'
            : ownerKind === 'vaccination'
              ? 'Nenhum comprovante anexado (foto da carteira). PDF, JPG ou PNG.'
              : 'Nenhum arquivo anexado (pedido, relatório). PDF, JPG ou PNG.'}
        </p>
      )}
      {files.map((file) => (
        <div key={file.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-container-low p-3">
          <Thumb key={file.blob_id} attachment={file} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body-md text-on-surface">{file.name}</span>
            <span className="text-label-md text-on-surface-variant">{fileLabel(file.mime, file.size)}</span>
          </div>
          <LarButton size="sm" variant="secondary" onClick={() => setOpened(file)}>
            Abrir
          </LarButton>
          <FileButton label="Trocar arquivo" disabled={busy} onChoose={([chosen]) => void replace(file, chosen!)} />
          <LarButton size="sm" variant="ghost" onClick={() => setRemoving(file)}>
            Tirar
          </LarButton>
        </div>
      ))}
      <FileButton label={ownerKind === 'exam' ? 'Anexar resultado' : 'Adicionar arquivo'} multiple disabled={busy} onChoose={(chosen) => void add(chosen)} />
      {opened && (
        <FileViewer
          key={`${opened.id}:${opened.blob_id}`}
          attachment={opened}
          previous={false}
          onClose={() => setOpened(null)}
          onExpired={onExpired}
          onLocked={() => fail({ error: 'health_locked' } as ApiError)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Tirar “${removing.name}”?`}
          action="Tirar"
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const target = removing;
            setRemoving(null);
            const problem = await deleteAttachment(target.id);
            if (problem) fail(problem);
            await load();
          }}
        >
          O arquivo some da casa e dos celulares. Não dá para desfazer.
        </ConfirmDialog>
      )}
      {asking && askResult && (
        <ConfirmDialog
          title={RESULT_ASKED}
          action="Marcar"
          danger={false}
          onCancel={() => setAsking(false)}
          onConfirm={async () => {
            setAsking(false);
            await askResult();
          }}
        >
          O exame passa para “Resultado recebido”.
        </ConfirmDialog>
      )}
    </section>
  );
}
