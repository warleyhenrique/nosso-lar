import { useEffect, useId, useRef, useState } from 'react';
import { searchAll } from '../api';
import type { ApiError, SearchResult } from '../api';
import { Icon } from '../icons';
import { errorMessage, OFFLINE } from '../messages';
import { countText, detailText, EMPTY_HINT, emptyText, groupResults, termOf } from '../search-rules';
import { Notice } from './feedback';
import { cx } from './cx';

const DEBOUNCE_MS = 200;

type State = { kind: 'idle' } | { kind: 'done'; term: string; results: SearchResult[] } | { kind: 'error'; message: string };

/** Busca em tudo (docs/design/componentes.md): janela modal com campo e resultados agrupados. */
export function CommandPalette({
  open,
  onClose,
  onOpen,
  onExpired,
}: {
  open: boolean;
  onClose: () => void;
  onOpen: (result: SearchResult) => void;
  onExpired: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const from = useRef<Element | null>(null);
  const [typed, setTyped] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [active, setActive] = useState(0);
  const id = useId();
  const expired = useRef(onExpired);
  expired.current = onExpired;

  // Abre e fecha o <dialog>; ao fechar, o foco volta de onde veio.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      from.current = document.activeElement;
      setTyped('');
      setState({ kind: 'idle' });
      setActive(0);
      element.showModal();
      input.current?.focus();
    } else if (!open && element.open) {
      element.close();
      if (from.current instanceof HTMLElement) from.current.focus();
    }
  }, [open]);

  // Espera 200 ms de pausa, cancela a busca anterior e ignora resposta fora de ordem.
  useEffect(() => {
    if (!open) return;
    const term = termOf(typed);
    if (term === null) {
      setState({ kind: 'idle' });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await searchAll(term, controller.signal);
        if (controller.signal.aborted) return;
        if (data) {
          setState({ kind: 'done', term, results: data });
          setActive(0);
        } else failed(error!);
      } catch {
        if (!controller.signal.aborted) setState({ kind: 'error', message: OFFLINE });
      }
    }, DEBOUNCE_MS);
    function failed(error: ApiError) {
      if (error.error === 'unauthenticated' || error.error === 'session_expired') expired.current();
      else setState({ kind: 'error', message: errorMessage(error) });
    }
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typed, open]);

  const sections = state.kind === 'done' ? groupResults(state.results) : [];
  const flat = sections.flatMap((section) => section.results);
  // Enquanto a busca nova não volta, a lista antiga fica à vista, mas não se escolhe nela.
  const fresh = state.kind === 'done' && state.term === termOf(typed);
  const rowId = (index: number) => `${id}-${index}`;

  function choose(result: SearchResult) {
    onOpen(result);
  }

  function key(event: React.KeyboardEvent) {
    if (flat.length === 0 || !fresh) return;
    const move = (to: number) => {
      event.preventDefault();
      setActive(to);
      document.getElementById(rowId(to))?.scrollIntoView?.({ block: 'nearest' });
    };
    if (event.key === 'ArrowDown') move((active + 1) % flat.length);
    else if (event.key === 'ArrowUp') move((active - 1 + flat.length) % flat.length);
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      choose(flat[active]!);
    }
  }

  const status =
    termOf(typed) === null
      ? typed.trim() === ''
        ? ''
        : EMPTY_HINT
      : state.kind === 'error'
        ? ''
        : !fresh
          ? 'Buscando…'
          : flat.length === 0
            ? emptyText(state.term)
            : countText(flat.length);
  let index = -1;

  return (
    <dialog
      ref={dialog}
      aria-label="Buscar em tudo"
      className="m-auto mt-24 w-full max-w-xl rounded-xl border-0 bg-surface-bright p-0 text-on-surface shadow-dialog backdrop:bg-scrim/40 max-[599px]:mt-4"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="flex flex-col" onKeyDown={key}>
        <div className="flex items-center gap-3 border-b border-outline-variant/60 px-4">
          <Icon name="search" />
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-label="Buscar em tudo"
            aria-expanded={flat.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={flat.length > 0 && fresh ? rowId(active) : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
            placeholder="Buscar pessoas, tarefas, listas…"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="min-h-14 min-w-0 flex-1 bg-transparent text-body-lg text-on-surface outline-none placeholder:text-on-surface-variant"
          />
        </div>
        <p role="status" className="m-0 px-4 py-2 text-body-sm text-on-surface-variant empty:hidden">
          {status}
        </p>
        {state.kind === 'error' && (
          <div className="px-4 pb-3">
            <Notice kind="error">{state.message}</Notice>
          </div>
        )}
        {flat.length > 0 && (
          <ul id={`${id}-list`} role="listbox" aria-label="Resultados" className="m-0 max-h-[60vh] list-none overflow-y-auto p-2">
            {sections.map(({ group, results }) => (
              <li key={group.key} role="presentation">
                <ul role="group" aria-labelledby={`${id}-${group.key}`} className="m-0 list-none p-0">
                  <li role="presentation" id={`${id}-${group.key}`} className="px-3 pt-3 pb-1 text-label-md text-on-surface-variant">
                    {group.label}
                  </li>
                  {results.map((result) => {
                    index += 1;
                    const mine = index;
                    const detail = detailText(result);
                    return (
                      <li
                        key={`${result.kind}:${result.id}`}
                        id={rowId(mine)}
                        role="option"
                        aria-selected={mine === active}
                        onClick={() => choose(result)}
                        onMouseMove={() => active !== mine && setActive(mine)}
                        className={cx(
                          'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border-l-4 px-3 py-2',
                          mine === active && fresh ? 'border-primary bg-primary-container' : 'border-transparent',
                        )}
                      >
                        <span className="text-on-surface-variant">
                          <Icon name={group.icon} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-body-md text-on-surface">{result.title}</span>
                          {detail && <span className="truncate text-body-sm text-on-surface-variant">{detail}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
