import { useEffect, useRef, useState } from 'react';
import { listItems, listLists } from './api';
import type { ApiError, ListItem } from './api';
import { LarButton, Notice } from './components';
import { orderOpen } from './list-rules';
import { LISTS_PATH } from './lists';
import { errorMessage, OFFLINE } from './messages';
import { cx, FOCUS } from './ui/cx';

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

  // Na tela, uma página simples; no papel, só a lista em preto e branco (`print:`).
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 bg-background p-8 text-on-surface print:max-w-none print:bg-surface-bright print:p-0 print:text-on-surface">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <a href={LISTS_PATH} className={cx('rounded-full px-3 py-2 text-label-lg text-primary hover:bg-surface-container', FOCUS)}>
          Voltar
        </a>
        {list && <LarButton onClick={() => window.print()}>Imprimir</LarButton>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {list && (
        <>
          <h1 className="m-0 font-display text-headline-lg">{list.name}</h1>
          {!list.open.length && <p className="m-0 text-body-md">Nada em aberto nesta lista.</p>}
          <ul className="m-0 flex list-none flex-col p-0">
            {list.open.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 border-b border-outline-variant py-3 text-body-lg print:break-inside-avoid print:border-on-surface"
              >
                <span className="size-5 shrink-0 rounded-sm border-[1.5px] border-outline print:border-on-surface" aria-hidden="true" />
                {[item.text, item.quantity].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
