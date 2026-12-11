import { useEffect, useRef, useState } from 'react';
import { getEmergencyCard, listPeople, listVaccinations } from './api';
import type { ApiError, EmergencyCard, Person, Vaccination } from './api';
import { LarButton, Notice, Table, Td, Th } from './components';
import { CardView, HEALTH_PATH } from './health';
import { LOCKED, updatedText } from './health-rules';
import { errorMessage, OFFLINE } from './messages';
import { shownName } from './people';
import { homeToday } from './task-rules';
import { pendingDate, PRINT_NOTE } from './vaccine-rules';
import { cx, FOCUS } from './ui/cx';

/** `/saude/<id>/ficha/imprimir`: a ficha de emergência numa página A4, em preto e branco. */
export function PrintCard({ personId, onExpired }: { personId: string; onExpired: () => void }) {
  const [data, setData] = useState<{ card: EmergencyCard; person: Person; people: Person[] } | null>(null);
  const [error, setError] = useState('');
  const printed = useRef(false);

  useEffect(() => {
    const fail = (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else if (problem.error === 'health_locked') setError(`${LOCKED} Abra a Saúde, confirme e imprima de novo.`);
      else setError(errorMessage(problem));
    };
    void (async () => {
      try {
        const [card, people] = await Promise.all([getEmergencyCard(personId), listPeople()]);
        if (card.error) return fail(card.error);
        if (people.error) return fail(people.error);
        const person = people.data.find((one) => one.id === personId);
        if (!person) return setError('Pessoa não encontrada.');
        setData({ card: card.data, person, people: people.data });
      } catch {
        setError(OFFLINE);
      }
    })();
  }, [personId, onExpired]);

  // A caixa de impressão abre sozinha, uma vez, quando a ficha chegou.
  useEffect(() => {
    if (!data || printed.current) return;
    printed.current = true;
    window.print();
  }, [data]);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 bg-background p-8 text-on-surface print:max-w-none print:bg-surface-bright print:p-0 print:text-on-surface">
      <style>{'@page { size: A4; margin: 15mm; }'}</style>
      <div className="flex items-center justify-between gap-3 print:hidden">
        <a href={HEALTH_PATH} className={cx('rounded-full px-3 py-2 text-label-lg text-primary hover:bg-surface-container', FOCUS)}>
          Voltar
        </a>
        {data && <LarButton onClick={() => window.print()}>Imprimir</LarButton>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <h1 className="m-0 font-display text-headline-lg">Ficha de emergência</h1>
          <CardView card={data.card} person={data.person} people={data.people} today={new Date()} />
          <p className="m-0 text-body-sm text-on-surface-variant print:text-on-surface">{updatedText(data.card)}</p>
        </>
      )}
    </main>
  );
}

/** `/saude/<id>/vacinas/imprimir`: a carteira de vacinação numa página A4. */
export function PrintVaccines({ personId, onExpired }: { personId: string; onExpired: () => void }) {
  const [data, setData] = useState<{ doses: Vaccination[]; person: Person } | null>(null);
  const [error, setError] = useState('');
  const printed = useRef(false);

  useEffect(() => {
    const fail = (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else if (problem.error === 'health_locked') setError(`${LOCKED} Abra a Saúde, confirme e imprima de novo.`);
      else setError(errorMessage(problem));
    };
    void (async () => {
      try {
        const [doses, people] = await Promise.all([listVaccinations(personId), listPeople()]);
        if (doses.error) return fail(doses.error);
        if (people.error) return fail(people.error);
        const person = people.data.find((one) => one.id === personId);
        if (!person) return setError('Pessoa não encontrada.');
        setData({ doses: doses.data, person });
      } catch {
        setError(OFFLINE);
      }
    })();
  }, [personId, onExpired]);

  useEffect(() => {
    if (!data || printed.current) return;
    printed.current = true;
    window.print();
  }, [data]);

  const today = homeToday(new Date());
  const applied = data?.doses.filter((one) => one.applied_on).sort((a, b) => a.applied_on!.localeCompare(b.applied_on!)) ?? [];
  const next =
    data?.doses
      .flatMap((dose) => {
        const date = pendingDate(dose, data.doses);
        return date ? [{ dose, date }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date)) ?? [];

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 bg-background p-8 text-on-surface print:max-w-none print:bg-surface-bright print:p-0 print:text-on-surface">
      <style>{'@page { size: A4; margin: 15mm; }'}</style>
      <div className="flex items-center justify-between gap-3 print:hidden">
        <a href={HEALTH_PATH} className={cx('rounded-full px-3 py-2 text-label-lg text-primary hover:bg-surface-container', FOCUS)}>
          Voltar
        </a>
        {data && <LarButton onClick={() => window.print()}>Imprimir</LarButton>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <h1 className="m-0 font-display text-headline-lg">Carteira de vacinação de {shownName(data.person)}</h1>
          {data.person.birth_date && <p className="m-0 text-body-md">Nascimento: {dayText(data.person.birth_date)}</p>}
          <h2 className="m-0 font-display text-title-md">Aplicadas</h2>
          {!applied.length ? (
            <p className="m-0 text-body-md">Nenhuma aplicação registrada.</p>
          ) : (
            <Table
              label="Aplicadas"
              head={
                <>
                  <Th>Vacina</Th>
                  <Th>Dose</Th>
                  <Th>Data</Th>
                  <Th>Lote</Th>
                  <Th>Local</Th>
                </>
              }
            >
              {applied.map((one) => (
                <tr key={one.id} className="break-inside-avoid border-b border-outline-variant">
                  <Td>{one.vaccine}</Td>
                  <Td>{one.dose_label ?? '—'}</Td>
                  <Td>{dayText(one.applied_on!)}</Td>
                  <Td>{one.lot ?? '—'}</Td>
                  <Td>{one.place ?? '—'}</Td>
                </tr>
              ))}
            </Table>
          )}
          {next.length > 0 && (
            <>
              <h2 className="m-0 font-display text-title-md">Próximas doses</h2>
              <Table
                label="Próximas doses"
                head={
                  <>
                    <Th>Vacina</Th>
                    <Th>Dose</Th>
                    <Th>Data</Th>
                  </>
                }
              >
                {next.map(({ dose, date }) => (
                  <tr key={dose.id} className="break-inside-avoid border-b border-outline-variant">
                    <Td>{dose.vaccine}</Td>
                    <Td>{dose.calendar_key ? (dose.dose_label ?? '—') : 'próxima'}</Td>
                    <Td>
                      {dayText(date)}
                      {date < today ? ' (atrasada)' : ''}
                    </Td>
                  </tr>
                ))}
              </Table>
            </>
          )}
          <p className="m-0 text-body-sm">{PRINT_NOTE}</p>
        </>
      )}
    </main>
  );
}

const dayText = (date: string) => date.split('-').reverse().join('/');
