import type { DragEvent, FormEvent, KeyboardEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createFavorite,
  createItem,
  createList,
  deleteFavorite,
  deleteItem,
  deleteList,
  listFavorites,
  listItems,
  listLists,
  listPeople,
  listUsers,
  updateItem,
  updateList,
} from './api';
import type { ApiError, List, ListCreate, ListFavorite, ListFields, ListItem, Person } from './api';
import {
  ChipButton,
  ConfirmDialog,
  EmptyState,
  IconButton,
  IconLink,
  LarButton,
  LarCard,
  LarSelect,
  LarTextField,
  ListPickerItem,
  Notice,
  PageHeader,
  Snackbar,
} from './components';
import { Icon } from './icons';
import { cx, FOCUS } from './ui/cx';
import {
  favoriteOf,
  findOpenDuplicate,
  missingFavorites,
  orderChecked,
  orderOpen,
  positionAt,
  sumQuantity,
} from './list-rules';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';

export const LISTS_PATH = '/listas';
export const UNDO_MS = 4_000;

/** O `icon` guardado na lista, com o desenho e o nome de cada um. */
const ICONS = {
  cart: ['shopping', 'Compras'],
  pill: ['pill', 'Farmácia'],
  gift: ['gift', 'Presentes'],
  suitcase: ['suitcase', 'Viagem'],
  home: ['home', 'Casa'],
  list: ['lists', 'Lista'],
} as const;
type ListIcon = keyof typeof ICONS;

type Duplicate = { item: ListItem; quantity: string };
/** A última estrela tocada, para o "Desfazer". */
type Starred = { n: number; listId: string; text: string; added: boolean };

/** Editar e apagar só aparecem com o mouse ou o foco na linha. */
const QUIET =
  'opacity-0 [@media(hover:none)]:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100';
const MENU_ITEM = cx(
  'min-h-11 cursor-pointer rounded-md px-3 text-left text-body-md text-on-surface hover:bg-surface-container',
  FOCUS,
);

export const printPath = (listId: string) => `/listas/${listId}/imprimir`;

/** Web "Listas": as listas à esquerda; os itens da escolhida e, abaixo, "Sempre compramos". */
export function ListsScreen({
  onExpired,
  openId = '',
  startItem = false,
}: {
  onExpired: () => void;
  /** A lista que o Hoje pediu para abrir. */
  openId?: string;
  /** Vindo do "Adicionar" do Hoje: o foco já vai para o campo de item. */
  startItem?: boolean;
}) {
  const [lists, setLists] = useState<List[] | null>(null);
  const [selectedId, setSelectedId] = useState(openId);
  /** `null` enquanto a lista escolhida não chegou. */
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [favorites, setFavorites] = useState<ListFavorite[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState<List | 'new' | null>(null);
  const [removing, setRemoving] = useState<List | null>(null);
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null);
  const [editing, setEditing] = useState('');
  const [dragged, setDragged] = useState('');
  /** Pegos escondidos, esperando os 4 s do "Desfazer". */
  const [clearing, setClearing] = useState<ListItem[]>([]);
  /** Passados os 4 s: escondidos até a casa apagar, já sem "Desfazer". */
  const [deleting, setDeleting] = useState<ListItem[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [starred, setStarred] = useState<Starred | null>(null);
  const stars = useRef(0);
  const addForm = useRef<HTMLFormElement>(null);
  /** Favorito tirado pela estrela: só é apagado quando o aviso fecha, para o "Desfazer" não zerar o uso. */
  const [removal, setRemoval] = useState<{ listId: string; id: string } | null>(null);

  const selected = lists?.find((list) => list.id === selectedId);

  // `!!selected`: o campo só existe depois que as listas chegam.
  const focused = useRef(false);
  useEffect(() => {
    if (!startItem || focused.current || !selected) return;
    focused.current = true;
    addForm.current?.querySelector('input')?.focus();
  }, [startItem, !!selected]);

  const fail = useCallback(
    (problem: ApiError) => {
      if (problem.error === 'unauthenticated' || problem.error === 'session_expired') onExpired();
      else setError(errorMessage(problem));
    },
    [onExpired],
  );

  const load = useCallback(async () => {
    try {
      const [found, people, users] = await Promise.all([listLists(), listPeople(), listUsers()]);
      const problem = found.error ?? people.error ?? users.error;
      if (problem) return fail(problem);
      const person = new Map(people.data!.map((item) => [item.id, item]));
      setPeople(person);
      setNames(
        new Map(
          users.data!.map((user) => {
            const found = person.get(user.person_id);
            return [user.id, found ? shownName(found) : ''];
          }),
        ),
      );
      setLists(found.data!);
      setSelectedId((current) =>
        found.data!.some((list) => list.id === current)
          ? current
          : (found.data!.find((list) => !list.archived)?.id ?? ''),
      );
      setError('');
    } catch {
      setError(OFFLINE);
    }
  }, [fail]);

  // A resposta de uma lista que já não está na tela é jogada fora.
  const wanted = useRef('');
  const loadItems = useCallback(
    async (listId: string) => {
      wanted.current = listId;
      if (!listId) return setItems([]);
      try {
        const [found, kept] = await Promise.all([listItems(listId), listFavorites(listId)]);
        if (wanted.current !== listId) return;
        const problem = found.error ?? kept.error;
        if (problem) return fail(problem);
        setItems(found.data!);
        setFavorites(kept.data!);
      } catch {
        setError(OFFLINE);
      }
    },
    [fail],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setItems(null);
    setFavorites([]);
    setDuplicate(null);
    setEditing('');
    void loadItems(selectedId);
  }, [selectedId, loadItems]);

  // A web é só online: ao voltar para a aba, busca o que os celulares mudaram.
  useEffect(() => {
    const refresh = () => {
      void load();
      void loadItems(wanted.current);
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load, loadItems]);

  /** Os que esperam por terem sido apagados um a um. */
  const single = useRef(new Set<string>());

  // Fechar a tela dentro dos 4 s deixa os itens onde estavam.
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null>): Promise<boolean> {
    try {
      const problem = await action();
      if (problem) {
        fail(problem);
        return false;
      }
      setError('');
      await loadItems(wanted.current);
      return true;
    } catch {
      setError(OFFLINE);
      return false;
    }
  }

  const hidden = new Set([...clearing, ...deleting].map((item) => item.id));
  const visible = (items ?? []).filter((item) => !hidden.has(item.id));
  const open = orderOpen(visible);
  const checked = orderChecked(visible);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const data = new FormData(element);
    const text = String(data.get('text')).trim();
    const quantity = String(data.get('quantity')).trim();
    if (!text) return;
    const same = findOpenDuplicate(visible, text);
    if (same) return setDuplicate({ item: same, quantity });
    if (await run(() => createItem(selectedId, { text, ...(quantity && { quantity }) }))) {
      element.reset();
      element.querySelector('input')?.focus();
    }
  }

  async function sum({ item, quantity }: Duplicate) {
    const total = sumQuantity(item.quantity, quantity);
    if (await run(() => updateItem(selectedId, item.id, { quantity: total }))) {
      setDuplicate(null);
      addForm.current?.reset();
    }
  }

  const shopping = selected?.kind === 'shopping';
  // Só com os itens na tela: sem eles, o que já está aberto apareceria como faltando.
  const kept = favorites.filter((favorite) => favorite.id !== removal?.id);
  const missing = shopping && items ? missingFavorites(kept, visible) : [];

  const addFavorite = ({ text, quantity }: ListFavorite) =>
    run(() => createItem(selectedId, { text, ...(quantity && { quantity }) }));

  /** Outro pode ter posto ou tirado antes: aí a tela só se atualiza, sem aviso. */
  const quietly = async (action: Promise<ApiError | null>) => {
    const problem = await action;
    return problem && ['invalid', 'invalid_request', 'deleted', 'not_found'].includes(problem.error) ? null : problem;
  };

  /** Fecha o aviso da estrela e apaga o favorito que esperava por ele. */
  async function settle() {
    setStarred(null);
    if (!removal) return;
    await run(() => quietly(deleteFavorite(removal.listId, removal.id)));
    setRemoval((current) => (current === removal ? null : current));
  }

  const starOf = (text: string) => favoriteOf(kept, text);

  async function star(item: ListItem) {
    const listId = selectedId;
    const favorite = starOf(item.text);
    const { text, quantity } = item;
    // Sem nada esperando, o aviso aparece na hora.
    if (removal) await settle();
    else setStarred(null);
    const notice = { n: ++stars.current, listId, text, added: !favorite };
    if (favorite) {
      setRemoval({ listId, id: favorite.id });
      setStarred(notice);
      return;
    }
    // Se outro já tinha posto, não há o que avisar nem desfazer.
    let created = false;
    await run(async () => {
      const problem = await createFavorite(listId, { text, ...(quantity && { quantity }) });
      created = !problem;
      return quietly(Promise.resolve(problem));
    });
    if (created && wanted.current === listId) setStarred(notice);
  }

  async function unstar({ listId, text, added }: Starred) {
    setStarred(null);
    if (!added) return setRemoval(null);
    const favorite = favoriteOf(favorites, text);
    if (favorite) await run(() => quietly(deleteFavorite(listId, favorite.id)));
  }

  const mark = (item: ListItem) => run(() => updateItem(selectedId, item.id, { checked: !item.checked }));

  const move = (id: string, to: number) => {
    if (to < 0 || to >= open.length || open[to]!.id === id) return;
    void run(() => updateItem(selectedId, id, { position: positionAt(open, id, to) }));
  };

  /** Apaga de verdade o que estava esperando. */
  const flush = async (pending: ListItem[]) => {
    setClearing([]);
    setDeleting((current) => [...current, ...pending]);
    const ok = await run(async () => {
      for (const listId of new Set(pending.map((item) => item.list_id))) {
        const found = await listItems(listId);
        if (found.error?.error === 'not_found') continue;
        if (found.error) return found.error;
        // Quem foi desmarcado por outro durante os 4 s fica.
        // O apagado pelo "×" vai mesmo sem estar pego.
        const still = new Set(found.data.filter((item) => item.checked).map((item) => item.id));
        for (const item of pending.filter((entry) => single.current.has(entry.id) || still.has(entry.id))) {
          const problem = await deleteItem(listId, item.id);
          // Já apagado por outro: está como se queria.
          if (problem && problem.error !== 'deleted') return problem;
        }
      }
      return null;
    });
    // Parou no meio: busca de novo, para os já apagados não voltarem à tela.
    if (!ok) await loadItems(wanted.current);
    for (const item of pending) single.current.delete(item.id);
    setDeleting((current) => current.filter((item) => !pending.includes(item)));
  };

  /** Esconde já e apaga depois dos 4 s, para dar para desfazer. */
  function later(more: ListItem[]) {
    void settle();
    const pending = [...clearing, ...more];
    setClearing(pending);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(pending), UNDO_MS);
  }

  const clearChecked = () => later(checked);

  function removeItem(item: ListItem) {
    single.current.add(item.id);
    later([item]);
  }

  function undo() {
    for (const item of clearing) single.current.delete(item.id);
    clearTimeout(timer.current);
    setClearing([]);
  }

  /** Setas andam entre os itens, Alt com seta muda a ordem. O espaço é do próprio botão de marcar. */
  function keys(event: KeyboardEvent<HTMLUListElement>) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const row = (event.target as HTMLElement).closest('li');
    if (!step || !row) return;
    event.preventDefault();
    const rows = [...event.currentTarget.children];
    const index = rows.indexOf(row);
    if (event.altKey) {
      if (row.dataset.id && !row.dataset.checked) move(row.dataset.id, index + step);
      return;
    }
    rows[index + step]?.querySelector<HTMLButtonElement>('[role="checkbox"]')?.focus();
  }

  function drop(event: DragEvent, to: number) {
    event.preventDefault();
    if (dragged) move(dragged, to);
    setDragged('');
  }

  async function saveItem(event: FormEvent<HTMLFormElement>, item: ListItem) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = String(data.get('text')).trim();
    const quantity = String(data.get('quantity')).trim();
    if (!text) return;
    const changed = {
      ...(text !== item.text && { text }),
      ...(quantity !== (item.quantity ?? '') && { quantity: quantity || null }),
    };
    if (!Object.keys(changed).length || (await run(() => updateItem(selectedId, item.id, changed)))) setEditing('');
  }

  async function saveList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    const icon = String(data.get('icon')) as ListIcon;
    try {
      const result =
        form === 'new'
          ? await createList({ name, icon, kind: String(data.get('kind')) as ListCreate['kind'] })
          : { error: (await changedList(form!, name, icon)) ?? undefined, data: undefined };
      if (result.error) return fail(result.error);
      setForm(null);
      await load();
      if (result.data) setSelectedId(result.data.id);
    } catch {
      setError(OFFLINE);
    }
  }

  /** `opened` é a lista como estava ao abrir o formulário: só o que a pessoa mudou vai. */
  async function changedList(opened: List, name: string, icon: ListIcon) {
    const fields = { ...(name !== opened.name && { name }), ...(icon !== opened.icon && { icon }) };
    return Object.keys(fields).length ? updateList(opened.id, fields) : null;
  }

  async function changeList(id: string, fields: ListFields) {
    if (await run(() => updateList(id, fields))) await load();
  }

  /** Troca a ordem com a vizinha. */
  async function moveList(list: List, step: number) {
    const active = lists!.filter((item) => !item.archived);
    const other = active[active.findIndex((item) => item.id === list.id) + step];
    if (!other) return;
    // Empate (duas criadas sem rede): passa para o outro lado da vizinha.
    const tie = other.position === list.position;
    await changeList(list.id, { position: tie ? other.position + step * 0.5 : other.position });
    await changeList(other.id, { position: list.position });
  }

  async function remove(list: List) {
    setRemoving(null);
    if (await run(() => deleteList(list.id))) await load();
  }

  const choose = (list: List) => (
    <li key={list.id}>
      <ListPickerItem
        icon={ICONS[list.icon as ListIcon]?.[0] ?? ICONS.list[0]}
        title={list.name}
        support={list.id === selectedId && items ? `${open.length} faltando` : undefined}
        selected={list.id === selectedId}
        onClick={() => {
          void settle();
          setSelectedId(list.id);
        }}
      />
    </li>
  );

  const requester = (item: ListItem) =>
    item.requested_by_person_id ? people.get(item.requested_by_person_id) : undefined;

  const row = (item: ListItem, index: number) => {
    const person = requester(item);
    const favorite = starOf(item.text);
    const support = [
      item.quantity,
      item.checked_by && names.get(item.checked_by),
      person && `pedido por ${shownName(person)}`,
    ].filter(Boolean);
    return (
      <li
        key={item.id}
        data-id={item.id}
        data-checked={item.checked || undefined}
        className="group/row flex items-center gap-1 border-b border-outline-variant/60 last:border-b-0"
        draggable={!item.checked && editing !== item.id}
        onDragStart={() => setDragged(item.id)}
        onDragOver={(event) => !item.checked && event.preventDefault()}
        onDrop={(event) => !item.checked && drop(event, index)}
      >
        {editing === item.id ? (
          <form
            className="grid flex-1 grid-cols-1 items-end sm:grid-cols-[1fr_9rem_auto_auto] gap-3 py-3"
            onSubmit={(event) => void saveItem(event, item)}
          >
            <LarTextField label="Item" name="text" defaultValue={item.text} maxLength={120} autoFocus />
            <LarTextField label="Quantidade do item" name="quantity" defaultValue={item.quantity} maxLength={40} />
            <LarButton type="submit">Salvar</LarButton>
            <LarButton variant="ghost" onClick={() => setEditing('')}>
              Cancelar
            </LarButton>
          </form>
        ) : (
          <>
            <button
              type="button"
              role="checkbox"
              aria-checked={item.checked}
              className={cx(
                'group/mark flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md py-1 text-left',
                FOCUS,
              )}
              onClick={() => void mark(item)}
            >
              <span
                className="grid size-5 shrink-0 place-items-center rounded-sm border-[1.5px] border-outline bg-surface-bright text-on-primary group-aria-checked/mark:border-primary group-aria-checked/mark:bg-primary *:opacity-0 group-aria-checked/mark:*:opacity-100"
                aria-hidden="true"
              >
                <Icon name="done" size={16} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-lg wrap-anywhere text-on-surface group-aria-checked/mark:text-on-surface-variant group-aria-checked/mark:line-through">
                  {item.text}
                </span>
                {support.length > 0 && (
                  <span className="text-body-sm text-on-surface-variant">{support.join(' · ')}</span>
                )}
              </span>
              {person && <Avatar person={person} />}
            </button>
            {shopping && (
              <IconButton
                icon="star"
                filled={!!favorite}
                tone={favorite ? 'highlight' : 'default'}
                label={
                  favorite ? `Tirar ${item.text} de sempre compramos` : `Pôr ${item.text} em sempre compramos`
                }
                onClick={() => void star(item)}
              />
            )}
            <IconButton
              icon="edit"
              className={QUIET}
              label={`Editar ${item.text}`}
              onClick={() => setEditing(item.id)}
            />
            <IconButton
              icon="close"
              className={QUIET}
              label={`Apagar ${item.text}`}
              onClick={() => removeItem(item)}
            />
          </>
        )}
      </li>
    );
  };

  if (!lists) return error ? <Notice kind="error">{error}</Notice> : null;
  const active = lists.filter((list) => !list.archived);
  const archived = lists.filter((list) => list.archived);

  return (
    <>
      <PageHeader
        title="Listas"
        description="Compras e listas da casa."
        actions={
          <LarButton variant="secondary" icon="add" onClick={() => setForm('new')}>
            Nova lista
          </LarButton>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-4">
          <LarCard aria-label="Listas da casa">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">{active.map(choose)}</ul>
            {archived.length > 0 && (
              <details className="mt-3 border-t border-outline-variant/60 pt-3">
                <summary className={cx('cursor-pointer rounded-md text-label-lg text-on-surface-variant', FOCUS)}>Arquivadas</summary>
                <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">{archived.map(choose)}</ul>
              </details>
            )}
          </LarCard>
          {shopping && items && kept.length > 0 && (
            <LarCard as="aside" aria-labelledby="favorites-title" className="flex flex-col gap-3">
              <h2 id="favorites-title" className="m-0 font-display text-title-md text-on-surface">
                Sempre compramos
              </h2>
              {missing.length === 0 ? (
                <p className="m-0 text-body-sm text-on-surface-variant">
                  Tudo o que vocês sempre compram já está na lista.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                  {missing.map((favorite) => (
                    <li key={favorite.id} className="flex items-center">
                      <ChipButton icon="add" onClick={() => void addFavorite(favorite)}>
                        {favorite.text}
                        {favorite.quantity && <span className="text-body-sm"> {favorite.quantity}</span>}
                      </ChipButton>
                      <IconButton
                        icon="close"
                        label={`Remover ${favorite.text} dos favoritos`}
                        onClick={() => void run(() => quietly(deleteFavorite(selectedId, favorite.id)))}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </LarCard>
          )}
        </div>
        <div className="flex flex-col gap-6 lg:col-span-8">
          {form && (
            <LarCard>
              <form
                className="flex flex-col gap-4"
                key={form === 'new' ? 'new' : form.id}
                onSubmit={(event) => void saveList(event)}
              >
                <LarTextField
                  label="Nome da lista"
                  name="name"
                  defaultValue={form === 'new' ? '' : form.name}
                  maxLength={60}
                  required
                  autoFocus
                />
                <LarSelect label="Ícone" name="icon" defaultValue={form === 'new' ? 'list' : form.icon}>
                  {Object.entries(ICONS).map(([value, [, label]]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </LarSelect>
                {form === 'new' && (
                  <LarSelect label="Tipo" name="kind" defaultValue="shopping">
                    <option value="shopping">Compras</option>
                    <option value="other">Outra</option>
                  </LarSelect>
                )}
                <div className="flex items-center gap-2">
                  <LarButton type="submit">Salvar lista</LarButton>
                  <LarButton variant="ghost" onClick={() => setForm(null)}>
                    Cancelar
                  </LarButton>
                </div>
              </form>
            </LarCard>
          )}
          {selected && (
            <LarCard className="flex flex-col gap-5">
              <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <h2 className="m-0 font-display text-headline-sm text-on-surface">{selected.name}</h2>
                  {items && visible.length > 0 && (
                    <p className="m-0 text-body-sm text-on-surface-variant">
                      {open.length} para pegar, {checked.length} {checked.length === 1 ? 'pego' : 'pegos'}
                    </p>
                  )}
                </div>
                <IconLink
                  icon="print"
                  label="Imprimir"
                  href={printPath(selected.id)}
                  target="_blank"
                  rel="noreferrer"
                />
                <Menu key={selected.id} label="Mais opções">
                  <button type="button" className={MENU_ITEM} onClick={() => setForm(selected)}>
                    Editar lista
                  </button>
                  {!selected.archived && (
                    <>
                      <button type="button" className={MENU_ITEM} onClick={() => void moveList(selected, -1)}>
                        Subir
                      </button>
                      <button type="button" className={MENU_ITEM} onClick={() => void moveList(selected, 1)}>
                        Descer
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={MENU_ITEM}
                    onClick={() => void changeList(selected.id, { archived: !selected.archived })}
                  >
                    {selected.archived ? 'Desarquivar' : 'Arquivar'}
                  </button>
                  <button type="button" className={cx(MENU_ITEM, 'text-error')} onClick={() => setRemoving(selected)}>
                    Apagar lista
                  </button>
                </Menu>
              </div>
              <form
                ref={addForm}
                className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_9rem_auto]"
                onSubmit={(event) => void add(event)}
                onChange={() => setDuplicate(null)}
              >
                <LarTextField label="Adicionar à lista" name="text" placeholder="Adicionar à lista" maxLength={120} />
                <LarTextField label="Quantidade" name="quantity" placeholder="Quantidade" maxLength={40} />
                <LarButton type="submit">Adicionar</LarButton>
              </form>
              {duplicate && (
                <Notice
                  kind="info"
                  action={
                    <>
                      <LarButton variant="plain" onClick={() => void sum(duplicate)}>
                        Somar a quantidade
                      </LarButton>
                      <LarButton variant="plain" onClick={() => setDuplicate(null)}>
                        Deixar como está
                      </LarButton>
                    </>
                  }
                >
                  {duplicate.item.text} já está na lista.
                </Notice>
              )}
              {items && !visible.length && (
                <EmptyState icon="lists" title="Lista vazia">
                  O que está faltando em casa?
                </EmptyState>
              )}
              {open.length > 0 && (
                <ul className="m-0 flex list-none flex-col p-0" aria-label="Abertos" onKeyDown={keys}>
                  {open.map(row)}
                </ul>
              )}
              {checked.length > 0 && (
                <div className="flex flex-col gap-2">
                  {!open.length && <p className="m-0 text-body-md text-on-surface">Pegou tudo.</p>}
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="m-0 font-display text-title-md text-on-surface">Pegos</h3>
                    <LarButton variant="ghost" onClick={clearChecked}>
                      Limpar pegos
                    </LarButton>
                  </div>
                  <ul className="m-0 flex list-none flex-col p-0" aria-label="Pegos" onKeyDown={keys}>
                    {checked.map(row)}
                  </ul>
                </div>
              )}
            </LarCard>
          )}
        </div>
      </div>
      {clearing.length > 0 ? (
        <Snackbar
          message={
            !clearing.some((item) => single.current.has(item.id))
              ? 'Pegos apagados.'
              : clearing.length === 1
                ? 'Item apagado.'
                : 'Itens apagados.'
          }
          action="Desfazer"
          onAction={undo}
          onClose={() => {}}
        />
      ) : (
        starred && (
          <Snackbar
            key={starred.n}
            message={`${starred.text} ${starred.added ? 'entrou em' : 'saiu de'} sempre compramos.`}
            action="Desfazer"
            onAction={() => void unstar(starred)}
            onClose={() => void settle()}
          />
        )
      )}
      {removing && (
        <ConfirmDialog
          title={`Apagar a lista ${removing.name}?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => void remove(removing)}
        >
          Os itens dela são apagados junto.
        </ConfirmDialog>
      )}
    </>
  );
}

/** Botão "⋯" com as ações menos usadas. Fecha ao escolher, ao sair do foco e no Esc. */
function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      className="relative"
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
      }}
    >
      <IconButton
        icon="options"
        label={label}
        aria-expanded={open}
        onClick={(event) => {
          // Safari não dá foco ao botão no clique, e sem foco o menu não fecharia ao sair.
          event.currentTarget.focus();
          setOpen(!open);
        }}
      />
      {open && (
        <div
          className="absolute top-full right-0 z-10 mt-1 flex min-w-44 flex-col rounded-lg border border-outline-variant/60 bg-surface-bright p-1 shadow-dialog"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            // O botão escolhido vai sumir: o foco volta ao "⋯" (um formulário que abra o pega depois).
            ref.current?.querySelector('button')?.focus();
            setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
