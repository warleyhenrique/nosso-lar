import { useEffect, useRef, useState } from 'react';
import { getEmergencyCard, listPeople } from './api';
import type { ApiError, EmergencyCard, Person } from './api';
import { LarButton, Notice } from './components';
import { CardView, HEALTH_PATH } from './health';
import { LOCKED, updatedText } from './health-rules';
import { errorMessage, OFFLINE } from './messages';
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
