// Carteira de vacinação na web (F2.3, docs/modulos/saude.md). Sem tela no Stitch: só componentes do kit.
import { useCallback, useEffect, useState } from 'react';
import { createVaccination, deleteVaccination, listVaccinations, updateVaccination } from './api';
import type { ApiError, Person, Reminder, Vaccination } from './api';
import {
  ConfirmDialog,
  FilterChips,
  LarButton,
  LarCard,
  LarChip,
  LarTextField,
  Notice,
  Table,
  TableGroup,
  TableRow,
  Td,
  Th,
} from './components';
import { OFFLINE } from './messages';
import { shownName } from './people';
import { homeToday } from './task-rules';
import { cx, FOCUS } from './ui/cx';
import {
  doseChips,
  NO_BIRTH_DATE,
  NO_VACCINES,
  VACCINE_FILTERS,
  VACCINE_NOTE,
  vaccineGroups,
} from './vaccine-rules';
import type { VaccineFilter } from './vaccine-rules';
import { VisitFiles } from './visits';

const GONE = 'Isso já não existe. A tela foi atualizada.';

type RunFn = (action: () => Promise<ApiError | null | undefined>) => Promise<boolean>;

export function VaccinesTab({
  person,
  fail,
  onProblem,
  onExpired,
  open,
}: {
  person: Person;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  /** Pedido da agenda ou do lembrete: abre a dose. */
  open?: string;
}) {
  const [doses, setDoses] = useState<Vaccination[] | null>(null);
  const [filter, setFilter] = useState<VaccineFilter>('all');
  const [editing, setEditing] = useState<string | null>(open ?? null);
  const [saving, setSaving] = useState(false);
  const name = shownName(person);

  const load = useCallback(async () => {
    try {
      const result = await listVaccinations(person.id);
      if (result.error) return fail(result.error);
      setDoses(result.data);
    } catch {
      onProblem(OFFLINE);
    }
  }, [person.id, fail, onProblem]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Grava, recarrega e diz se deu certo. */
  const run: RunFn = async (action) => {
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
  };

  if (!doses) return null;
  const today = homeToday(new Date());
  const dose = doses.find((one) => one.id === editing);
  const groups = vaccineGroups(doses, filter, today);

  return (
    <div className="flex flex-col gap-4">
      {editing && editing !== 'new' && !dose && <Notice kind="info">{GONE}</Notice>}
      {!person.birth_date && <Notice kind="attention">{NO_BIRTH_DATE}</Notice>}
      <LarCard padding="lg" aria-label="Vacinas">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 font-display text-title-md text-on-surface">Carteira de vacinação</h3>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/saude/${person.id}/vacinas/imprimir`}
                target="_blank"
                rel="noreferrer"
                className={cx('rounded-full px-3 py-2 text-label-lg text-primary hover:bg-surface-container', FOCUS)}
              >
                Imprimir carteira de vacinação
              </a>
              <LarButton size="sm" variant="secondary" icon="add" onClick={() => setEditing('new')}>
                Registrar vacina
              </LarButton>
            </div>
          </div>
          <p className="m-0 text-body-sm text-on-surface-variant">{VACCINE_NOTE}</p>
          {!doses.length ? (
            <p className="m-0 text-body-md text-on-surface-variant">{NO_VACCINES}</p>
          ) : (
            <>
              <FilterChips
                label="Situação"
                options={[...VACCINE_FILTERS]}
                value={filter}
                onChange={(value) => setFilter(value as VaccineFilter)}
              />
              {!groups.length ? (
                <p className="m-0 text-body-md text-on-surface-variant">Nenhuma dose nesta situação.</p>
              ) : (
                <Table
                  label={`Vacinas de ${name}`}
                  grouped
                  head={
                    <>
                      <Th>Dose</Th>
                      <Th>Situação</Th>
                      <Th>Local</Th>
                      <Th>Lote</Th>
                    </>
                  }
                >
                  {groups.map((group) => (
                    <TableGroup key={group.vaccine} title={group.vaccine} columns={4}>
                      {group.doses.map((one) => (
                        <TableRow key={one.id} selected={editing === one.id} onSelect={() => setEditing(one.id)}>
                          <Td>{one.dose_label ?? 'Dose'}</Td>
                          <Td>
                            <span className="flex flex-wrap gap-1">
                              {doseChips(one, doses, today).map((chip) => (
                                <LarChip key={chip.text} tone={chip.tone}>
                                  {chip.text}
                                </LarChip>
                              ))}
                            </span>
                          </Td>
                          <Td>{one.place ?? '—'}</Td>
                          <Td>{one.lot ?? '—'}</Td>
                        </TableRow>
                      ))}
                    </TableGroup>
                  ))}
                </Table>
              )}
            </>
          )}
          {(editing === 'new' || dose) && (
            <DoseForm
              key={editing}
              item={dose ?? null}
              personId={person.id}
              today={today}
              saving={saving}
              run={run}
              fail={fail}
              onProblem={onProblem}
              onExpired={onExpired}
              onClose={() => setEditing(null)}
            />
          )}
        </div>
      </LarCard>
    </div>
  );
}

function DoseForm({
  item,
  personId,
  today,
  saving,
  run,
  fail,
  onProblem,
  onExpired,
  onClose,
}: {
  item: Vaccination | null;
  personId: string;
  today: string;
  saving: boolean;
  run: RunFn;
  fail: (problem: ApiError) => void;
  onProblem: (message: string) => void;
  onExpired: () => void;
  onClose: () => void;
}) {
  const expected = Boolean(item?.calendar_key);
  const [vaccine, setVaccine] = useState(item?.vaccine ?? '');
  const [label, setLabel] = useState(item?.dose_label ?? '');
  // Registrar a aplicação já vem com hoje.
  const [applied, setApplied] = useState(item?.applied_on ?? today);
  const [place, setPlace] = useState(item?.place ?? '');
  const [lot, setLot] = useState(item?.lot ?? '');
  const [next, setNext] = useState(item?.next_due_on ?? '');
  const [removing, setRemoving] = useState(false);
  const title = !item ? 'Registrar vacina' : item.applied_on ? 'Editar aplicação' : 'Registrar aplicação';

  const problem = (): string => {
    if (!vaccine.trim()) return 'Diga o nome da vacina.';
    if (!applied) return 'Diga o dia da aplicação.';
    if (applied > today) return 'A aplicação não pode ser no futuro.';
    if (next && next <= applied) return 'A próxima dose tem de ser depois da aplicação.';
    return '';
  };

  const save = () => {
    if (!item) {
      return run(
        async () =>
          (
            await createVaccination({
              person_id: personId,
              vaccine: vaccine.trim(),
              applied_on: applied,
              ...(label.trim() && { dose_label: label.trim() }),
              ...(place.trim() && { place: place.trim() }),
              ...(lot.trim() && { lot: lot.trim() }),
              ...(next && { next_due_on: next }),
            })
          ).error ?? null,
      );
    }
    // Só vai o que mudou; o nome e o rótulo da dose do calendário são da casa.
    const changes = {
      ...(applied !== (item.applied_on ?? '') && { applied_on: applied }),
      ...(place.trim() !== (item.place ?? '') && { place: place.trim() || null }),
      ...(lot.trim() !== (item.lot ?? '') && { lot: lot.trim() || null }),
      ...(!expected && vaccine.trim() !== item.vaccine && { vaccine: vaccine.trim() }),
      ...(!expected && label.trim() !== (item.dose_label ?? '') && { dose_label: label.trim() || null }),
      ...(!expected && next !== (item.next_due_on ?? '') && { next_due_on: next || null }),
    };
    return run(async () =>
      Object.keys(changes).length ? ((await updateVaccination(item.id, changes)).error ?? null) : null,
    );
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-surface-container p-4">
      <form
        className="flex flex-col gap-3"
        aria-label={title}
        onSubmit={async (event) => {
          event.preventDefault();
          const wrong = problem();
          if (wrong) return onProblem(wrong);
          if (await save()) onClose();
        }}
      >
        <h4 className="m-0 font-display text-title-md text-on-surface">
          {expected ? `${item!.vaccine} · ${item!.dose_label}` : title}
        </h4>
        {!expected && (
          <>
            <LarTextField label="Vacina" value={vaccine} maxLength={80} onChange={(event) => setVaccine(event.target.value)} />
            <LarTextField label="Dose (opcional)" value={label} maxLength={40} onChange={(event) => setLabel(event.target.value)} />
          </>
        )}
        <LarTextField label="Aplicada em" type="date" max={today} value={applied} onChange={(event) => setApplied(event.target.value)} />
        <LarTextField label="Local" value={place} maxLength={120} onChange={(event) => setPlace(event.target.value)} />
        <LarTextField label="Lote" value={lot} maxLength={60} onChange={(event) => setLot(event.target.value)} />
        {!expected && (
          <LarTextField label="Próxima dose em (opcional)" type="date" value={next} onChange={(event) => setNext(event.target.value)} />
        )}
        <div className="flex flex-wrap gap-2">
          <LarButton type="submit" disabled={saving}>
            Salvar
          </LarButton>
          <LarButton variant="ghost" onClick={onClose}>
            Cancelar
          </LarButton>
          {expected && item?.applied_on && (
            <LarButton
              variant="ghost"
              disabled={saving}
              onClick={async () => {
                if (await run(async () => (await updateVaccination(item.id, { applied_on: null })).error ?? null)) onClose();
              }}
            >
              Desfazer aplicação
            </LarButton>
          )}
          {item && !expected && (
            <LarButton variant="ghost" onClick={() => setRemoving(true)}>
              Apagar vacina
            </LarButton>
          )}
        </div>
      </form>
      {item ? (
        <VisitFiles ownerKind="vaccination" ownerId={item.id} fail={fail} onProblem={onProblem} onExpired={onExpired} />
      ) : (
        <p className="m-0 text-body-sm text-on-surface-variant">Salve a vacina para anexar o comprovante.</p>
      )}
      {removing && (
        <ConfirmDialog
          title="Apagar a vacina?"
          action="Apagar"
          disabled={saving}
          onCancel={() => setRemoving(false)}
          onConfirm={async () => {
            setRemoving(false);
            if (await run(() => deleteVaccination(item!.id))) onClose();
          }}
        >
          O registro, o evento da agenda, o aviso e o comprovante somem. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </div>
  );
}

/**
 * As doses por trás dos avisos de vacina, para Lembretes e Hoje. As doses são saúde: com a trava
 * vencida (`locked`), o resto da tela continua.
 */
export async function warnedDoses(
  reminders: Reminder[],
): Promise<{ doses: Vaccination[]; locked: boolean; problem?: ApiError }> {
  const ids = reminders.flatMap((one) =>
    one.linked_kind === 'vaccination' && one.subject_person_id ? [one.subject_person_id] : [],
  );
  const cards = await Promise.all([...new Set(ids)].map((personId) => listVaccinations(personId)));
  return {
    doses: cards.flatMap((one) => one.data ?? []),
    locked: cards.some((one) => one.error?.error === 'health_locked'),
    // Quem deixou de ver a saúde de alguém recebe 404: o aviso só sai da lista.
    problem: cards.map((one) => one.error).find((one) => one && one.error !== 'health_locked' && one.error !== 'not_found'),
  };
}
