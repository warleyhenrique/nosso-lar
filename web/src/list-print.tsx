import { useEffect, useRef, useState } from 'react';
import { listItems, listLists } from './api';
import type { ApiError, ListItem } from './api';
import { LarButton, Notice } from './components';
import { orderOpen } from './list-rules';
import { LISTS_PATH } from './lists';
import { errorMessage, OFFLINE } from './messages';

/** `/listas/<id>/imprimir`: os itens abertos em preto e branco, com caixas para marcar. */
export function PrintList({ listId, onExpired }: { listId: string; onExpired: () => void }) {
  const [list, setList] = useState<{ name: string; open: ListItem[] } | null>(null);
  const [error, setError] = useState('');
  const printed = useRef(false);

  useEffect(() => {
    const fail = (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    };
    void (async () => {
      try {
        const lists = await listLists();
        if (lists.error) return fail(lists.error);
        const found = lists.data.find((item) => item.id === listId);
        if (!found) return setError('Lista não encontrada.');
        const items = await listItems(listId);
        if (items.error) return fail(items.error);
        setList({ name: found.name, open: orderOpen(items.data) });
      } catch {
        setError(OFFLINE);
      }
    })();
  }, [listId, onExpired]);

  // A caixa de impressão abre sozinha, uma vez, quando há o que imprimir.
  useEffect(() => {
    if (!list?.open.length || printed.current) return;
    printed.current = true;
    window.print();
  }, [list]);

  return (
    <main className="print">
      <div className="print__actions">
        <a href={LISTS_PATH}>Voltar</a>
        {list && <LarButton onClick={() => window.print()}>Imprimir</LarButton>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {list && (
        <>
          <h1>{list.name}</h1>
          {!list.open.length && <p>Nada em aberto nesta lista.</p>}
          <ul>
            {list.open.map((item) => (
              <li key={item.id}>
                <span className="print__box" aria-hidden="true" />
                {[item.text, item.quantity].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
