// Documentos (docs/modulos/documentos.md). Sem tela no Stitch: só componentes que já existem.
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createDocument,
  createDocumentType,
  deleteDocument,
  deleteDocumentType,
  listAttachments,
  listDocuments,
  listDocumentTypes,
  listKeepOffline,
  listPeople,
  listUsers,
  updateDocument,
  updateDocumentType,
} from './api';
import type { ApiError, Attachment, DocumentType, FamilyDocument, KeepOffline, Me, Person, User } from './api';
import {
  Badge,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterChips,
  LarButton,
  LarCard,
  LarSelect,
  LarTextArea,
  LarTextField,
  ListRow,
  Notice,
  PageHeader,
  Table,
  TableRow,
  Td,
  Th,
} from './components';
import {
  brDate,
  DEFAULT_NOTICE_DAYS,
  documentChanges,
  documentCreate,
  documentDraft,
  documentName,
  documentProblem,
  emptyDraft,
  expiring,
  expiryOf,
  matches,
  noticeDays,
  noticeOf,
  sortDocuments,
  typeName,
  typeProblem,
} from './document-rules';
import type { DocumentDraft, SortKey } from './document-rules';
import { AccessLog, DocumentFiles, DropArea, RenewPanel } from './document-files';
import { errorMessage, OFFLINE } from './messages';
import { Avatar, shownName } from './people';
import { homeToday } from './task-rules';
import { cx, FOCUS } from './ui/cx';

export const DOCUMENTS_PATH = '/documentos';

const GONE = 'Esse documento foi apagado em outro aparelho.';
const EMPTY = 'Comece pelos que você mais procura: RG, CPF e carteirinha do plano.';

type Data = {
  documents: FamilyDocument[];
  types: DocumentType[];
  people: Person[];
  attachments: Attachment[];
  marks: KeepOffline[];
  users: User[];
};

export function DocumentsScreen({
  me,
  onExpired,
  openId,
  startNew = false,
}: {
  me: Me;
  onExpired: () => void;
  openId?: string;
  /** Vindo do "Adicionar" do Hoje: já abre o formulário. */
  startNew?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [person, setPerson] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'expiry', descending: false });
  const [chosen, setChosen] = useState(openId ?? '');
  /** `new` é um documento novo. */
  const [form, setForm] = useState<FamilyDocument | 'new' | null>(startNew ? 'new' : null);
  const [types, setTypes] = useState(false);
  const [removing, setRemoving] = useState<FamilyDocument | null>(null);
  const [saving, setSaving] = useState(false);
  /** O que está aberto por baixo do documento: nada, a renovação ou o histórico. */
  const [extra, setExtra] = useState<'renew' | 'log' | null>(null);
  const search = useRef<HTMLDivElement>(null);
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
      const [documents, documentTypes, people, attachments, marks, users] = await Promise.all([
        listDocuments(),
        listDocumentTypes(),
        listPeople(),
        listAttachments(),
        listKeepOffline(),
        listUsers(),
      ]);
      if (wanted.current !== mine) return;
      const problem =
        documents.error ?? documentTypes.error ?? people.error ?? attachments.error ?? marks.error ?? users.error;
      if (problem) return fail(problem);
      setData({
        documents: documents.data!,
        types: documentTypes.data!,
        people: people.data!,
        attachments: attachments.data!,
        marks: marks.data!,
        users: users.data!,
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

  // "/" leva ao filtro, sem roubar a barra de quem está escrevendo.
  useEffect(() => {
    const slash = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== '/' || event.ctrlKey || event.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        return;
      }
      event.preventDefault();
      search.current?.querySelector('input')?.focus();
    };
    window.addEventListener('keydown', slash);
    return () => window.removeEventListener('keydown', slash);
  }, []);

  /** Grava, recarrega e diz se deu certo. */
  async function run(action: () => Promise<ApiError | null | undefined>): Promise<boolean> {
    setSaving(true);
    let ok = false;
    try {
      const problem = await action();
      await load();
      if (!problem) ok = true;
      else fail(problem, problem.error === 'deleted' || problem.error === 'not_found' ? GONE : undefined);
    } catch {
      setError(OFFLINE);
    }
    setSaving(false);
    return ok;
  }

  if (!data) return error ? <Notice kind="error">{error}</Notice> : null;

  const today = homeToday(new Date());
  const owner = (document: FamilyDocument) => data.people.find((one) => one.id === document.person_id);
  const whose = (document: FamilyDocument) => {
    const found = owner(document);
    return found ? shownName(found) : '';
  };
  const filtered = data.people.find((one) => one.id === person);
  const theirs = data.documents.filter((one) => !filtered || one.person_id === filtered.id);
  const found = theirs.filter((one) => matches(one, data.types, query));
  const urgent = expiring(found, data.types, today);
  const selected = data.documents.find((one) => one.id === chosen);

  const choose = (id: string) => {
    setChosen(id);
    setForm(null);
    setTypes(false);
    setExtra(null);
  };
  const start = () => {
    setForm('new');
    setChosen('');
    setTypes(false);
  };
  const newButton = (
    <LarButton icon="add" onClick={start}>
      Novo documento
    </LarButton>
  );

  async function save(opened: FamilyDocument | 'new', before: DocumentDraft, draft: DocumentDraft) {
    let created = '';
    const changes = documentChanges(before, draft);
    if (opened !== 'new' && !Object.keys(changes).length) return setForm(null);
    const ok = await run(async () => {
      if (opened !== 'new') return updateDocument(opened.id, changes);
      const result = await createDocument(documentCreate(draft));
      if (result.error) return result.error;
      created = result.data.id;
      return null;
    });
    if (ok) choose(created || chosen);
  }

  const chip = (document: FamilyDocument) => {
    const expiry = expiryOf(document, data.types, today);
    return expiry && <Badge tone={expiry.tone}>{expiry.text}</Badge>;
  };

  const heading = (key: SortKey, label: string) => (
    <Th aria-sort={sort.key === key ? (sort.descending ? 'descending' : 'ascending') : undefined}>
      <button
        type="button"
        className={cx('min-h-9 cursor-pointer rounded-sm text-label-md', FOCUS)}
        onClick={() => setSort({ key, descending: sort.key === key && !sort.descending })}
      >
        {label}
        {sort.key === key && <span aria-hidden="true">{sort.descending ? ' ↓' : ' ↑'}</span>}
      </button>
    </Th>
  );

  const detail = (document: FamilyDocument) => {
    const days = noticeOf(document, data.types);
    const number = document.number;
    // Admin, a própria pessoa e quem responde por ela (docs/02-permissoes.md).
    const seesLog =
      me.role === 'admin' ||
      document.person_id === me.person_id ||
      !!owner(document)?.guardian_user_ids?.includes(me.user_id);
    const mine = data.people.find((one) => one.id === me.person_id);
    return (
      <LarCard padding="lg" aria-label="Documento">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 font-display text-headline-sm text-on-surface">{documentName(document, data.types)}</h2>
            {chip(document)}
          </div>
          <DescriptionList
            items={[
              { term: 'De quem', detail: whose(document) },
              { term: 'Tipo', detail: typeName(document, data.types) },
              ...(number
                ? [
                    {
                      term: 'Número',
                      detail: (
                        <span className="flex flex-wrap items-center gap-2">
                          {number}
                          <LarButton
                            size="sm"
                            variant="ghost"
                            icon="copy"
                            onClick={() =>
                              void navigator.clipboard
                                .writeText(number)
                                .catch(() => setError('Não deu para copiar. Selecione o número e copie.'))
                            }
                          >
                            Copiar
                          </LarButton>
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(document.issued_on ? [{ term: 'Emissão', detail: brDate(document.issued_on) }] : []),
              ...(document.expires_on
                ? [
                    { term: 'Validade', detail: brDate(document.expires_on) },
                    { term: 'Aviso', detail: `${days} ${days === 1 ? 'dia' : 'dias'} antes e no dia` },
                  ]
                : []),
              ...(document.notes
                ? [{ term: 'Notas', detail: <span className="whitespace-pre-wrap">{document.notes}</span> }]
                : []),
            ]}
          />
          <DocumentFiles
            key={document.id}
            document={document}
            attachments={data.attachments}
            marks={data.marks}
            myName={mine ? shownName(mine) : me.name}
            saving={saving}
            run={run}
            onProblem={setError}
            onExpired={onExpired}
          />
          {extra === 'renew' && (
            <RenewPanel
              key={document.id}
              document={document}
              attachments={data.attachments}
              saving={saving}
              run={run}
              onProblem={setError}
              onClose={() => setExtra(null)}
            />
          )}
          {extra === 'log' && seesLog && (
            <AccessLog
              key={document.id}
              documentId={document.id}
              users={data.users}
              people={data.people}
              onExpired={onExpired}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <LarButton variant="secondary" onClick={() => setForm(document)}>
              Editar
            </LarButton>
            <LarButton variant="secondary" onClick={() => setExtra('renew')}>
              Renovar
            </LarButton>
            {seesLog && (
              <LarButton variant="ghost" onClick={() => setExtra('log')}>
                Quem abriu
              </LarButton>
            )}
            <LarButton variant="danger" onClick={() => setRemoving(document)}>
              Apagar documento
            </LarButton>
            <LarButton variant="ghost" onClick={() => setChosen('')}>
              Fechar
            </LarButton>
          </div>
        </div>
      </LarCard>
    );
  };

  const panel = types ? (
    <TypesPanel me={me} data={data} onChanged={load} onExpired={onExpired} onClose={() => setTypes(false)} />
  ) : form ? (
    <DocumentForm
      key={form === 'new' ? 'new' : form.id}
      opened={form}
      data={data}
      person={person}
      saving={saving}
      onSave={(before, draft) => void save(form, before, draft)}
      onCancel={() => setForm(null)}
    />
  ) : (
    selected && detail(selected)
  );

  return (
    <>
      <PageHeader
        title="Documentos"
        actions={
          <>
            <LarButton
              variant="ghost"
              onClick={() => {
                setTypes(true);
                setForm(null);
              }}
            >
              Tipos
            </LarButton>
            {newButton}
          </>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      <DropArea people={data.people} types={data.types} person={person} run={run} />
      {data.documents.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <FilterChips
            label="De quem"
            options={[
              { value: '', label: 'Todos' },
              ...data.people.map((one) => ({ value: one.id, label: shownName(one) })),
            ]}
            value={person}
            onChange={setPerson}
          />
          <div ref={search}>
            <LarTextField
              label="Filtrar"
              type="search"
              icon="search"
              hint="Tipo, título ou número. Atalho: /"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className={cx('flex flex-col gap-6', panel ? 'xl:col-span-7' : 'xl:col-span-12')}>
          {!data.documents.length ? (
            <LarCard>
              <EmptyState icon="document" title="Nenhum documento ainda." action={newButton}>
                {EMPTY}
              </EmptyState>
            </LarCard>
          ) : filtered && !theirs.length ? (
            <LarCard>
              <EmptyState
                icon="document"
                title={`Nada de ${shownName(filtered)} por aqui.`}
                action={<LarButton onClick={start}>Adicionar para {shownName(filtered)}</LarButton>}
              >
                {''}
              </EmptyState>
            </LarCard>
          ) : !found.length ? (
            <p className="m-0 text-body-md text-on-surface-variant">Nada com “{query}”.</p>
          ) : (
            <>
              {urgent.length > 0 && (
                <section aria-label="Vencendo" className="flex flex-col gap-2">
                  <h2 className="m-0 font-display text-title-md text-on-surface">Vencendo</h2>
                  <LarCard>
                    {urgent.map((one) => (
                      <ListRow
                        key={one.id}
                        title={
                          <button
                            type="button"
                            className={cx('cursor-pointer rounded-sm text-left', FOCUS)}
                            onClick={() => choose(one.id)}
                          >
                            {documentName(one, data.types)} de {whose(one)}
                          </button>
                        }
                        support={`Validade ${brDate(one.expires_on!)}`}
                        end={chip(one)}
                      />
                    ))}
                  </LarCard>
                </section>
              )}
              <LarCard padding="none">
                <Table
                  label="Documentos"
                  head={
                    <>
                      {heading('document', 'Documento')}
                      {heading('person', 'De quem')}
                      {heading('expiry', 'Validade')}
                      <Th>Situação</Th>
                    </>
                  }
                >
                  {sortDocuments(found, data.types, whose, sort.key, sort.descending).map((one) => (
                    <TableRow key={one.id} selected={one.id === chosen} onSelect={() => choose(one.id)}>
                      <Td>{documentName(one, data.types)}</Td>
                      <Td>
                        <span className="flex items-center gap-2">
                          {owner(one) && <Avatar person={owner(one)!} size={32} />}
                          {whose(one)}
                        </span>
                      </Td>
                      <Td>{one.expires_on ? brDate(one.expires_on) : ''}</Td>
                      <Td>{chip(one)}</Td>
                    </TableRow>
                  ))}
                </Table>
              </LarCard>
            </>
          )}
        </div>
        {panel && <div className="xl:sticky xl:top-6 xl:col-span-5 xl:max-h-screen xl:overflow-y-auto">{panel}</div>}
      </div>
      {removing && (
        <ConfirmDialog
          title={`Apagar “${documentName(removing, data.types)} de ${whose(removing)}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(() => deleteDocument(removing.id)).then((ok) => ok && setChosen(''));
          }}
        >
          Some do servidor e dos celulares. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </>
  );
}

function DocumentForm({
  opened,
  data,
  person,
  saving,
  onSave,
  onCancel,
}: {
  opened: FamilyDocument | 'new';
  data: Data;
  person: string;
  saving: boolean;
  onSave: (before: DocumentDraft, draft: DocumentDraft) => void;
  onCancel: () => void;
}) {
  const [before] = useState(() => (opened === 'new' ? emptyDraft(person) : documentDraft(opened)));
  const [draft, setDraft] = useState(before);
  const [problem, setProblem] = useState('');
  const change = (fields: Partial<DocumentDraft>) => {
    setDraft((old) => ({ ...old, ...fields }));
    setProblem('');
  };
  const heading = opened === 'new' ? 'Novo documento' : 'Editar documento';
  const usual = data.types.find((one) => one.id === draft.typeId)?.notice_days ?? DEFAULT_NOTICE_DAYS;

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = documentProblem(draft);
    setProblem(wrong);
    if (!wrong) onSave(before, draft);
  }

  return (
    <LarCard padding="lg">
      <form className="flex flex-col gap-4" aria-label={heading} onSubmit={submit}>
        <h2 className="m-0 font-display text-headline-sm text-on-surface">{heading}</h2>
        <LarSelect label="De quem" value={draft.personId} onChange={(event) => change({ personId: event.target.value })}>
          <option value="">Escolha</option>
          {data.people.map((one) => (
            <option key={one.id} value={one.id}>
              {shownName(one)}
            </option>
          ))}
        </LarSelect>
        <LarSelect label="Tipo" value={draft.typeId} onChange={(event) => change({ typeId: event.target.value })}>
          <option value="">Escolha</option>
          {data.types.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </LarSelect>
        <LarTextField
          label="Título (se quiser)"
          value={draft.title}
          maxLength={80}
          onChange={(event) => change({ title: event.target.value })}
        />
        <LarTextField
          label="Número"
          value={draft.number}
          maxLength={60}
          autoComplete="off"
          onChange={(event) => change({ number: event.target.value })}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LarTextField
            label="Emissão"
            type="date"
            value={draft.issuedOn}
            onChange={(event) => change({ issuedOn: event.target.value })}
          />
          <LarTextField
            label="Validade"
            type="date"
            value={draft.expiresOn}
            onChange={(event) => change({ expiresOn: event.target.value })}
          />
        </div>
        <LarTextField
          label="Avisar quantos dias antes"
          hint={`Vazio: ${usual} dias, o do tipo.`}
          inputMode="numeric"
          value={draft.notice}
          maxLength={3}
          onChange={(event) => change({ notice: event.target.value.replace(/\D/g, '') })}
        />
        <LarTextArea
          label="Notas"
          value={draft.notes}
          maxLength={2000}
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

/** "Tipos de documento": admin e membro criam e mudam o aviso; só o admin apaga. */
function TypesPanel({
  me,
  data,
  onChanged,
  onExpired,
  onClose,
}: {
  me: Me;
  data: Data;
  onChanged: () => Promise<void>;
  onExpired: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<DocumentType | null>(null);

  async function run(action: () => Promise<ApiError | null | undefined>): Promise<boolean> {
    try {
      const problem = await action();
      await onChanged();
      if (problem?.error === 'unauthenticated' || problem?.error === 'session_expired') onExpired();
      setError(problem ? errorMessage(problem) : '');
      return !problem;
    } catch {
      setError(OFFLINE);
      return false;
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name')).trim();
    const notice = String(fields.get('notice'));
    const wrong = typeProblem(data.types, '', name, notice);
    setError(wrong);
    if (wrong) return;
    void run(async () => (await createDocumentType({ name, notice_days: noticeDays(notice)! })).error).then(
      (ok) => ok && form.reset(),
    );
  }

  /** Grava ao sair do campo, se mudou. */
  function change(type: DocumentType, name: string, notice: string) {
    if (name === type.name && notice === String(type.notice_days)) return;
    const wrong = typeProblem(data.types, type.id, name, notice);
    setError(wrong);
    if (wrong) return;
    const days = noticeDays(notice)!;
    void run(() =>
      updateDocumentType(type.id, type.builtin ? { notice_days: days } : { name: name.trim(), notice_days: days }),
    );
  }

  return (
    <LarCard padding="lg" className="flex flex-col gap-4" aria-label="Tipos de documento">
      <h2 className="m-0 font-display text-headline-sm text-on-surface">Tipos de documento</h2>
      {error && <Notice kind="error">{error}</Notice>}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {data.types.map((type) => {
          const used = data.documents.some((one) => one.type_id === type.id);
          return (
            // O valor entra na chave: o que outro aparelho mudou aparece no campo, em vez do antigo.
            <li key={`${type.id}:${type.name}:${type.notice_days}`} className="flex flex-wrap items-end gap-2">
              {type.builtin ? (
                <span className="min-w-40 flex-1 pb-3 text-body-md text-on-surface">{type.name}</span>
              ) : (
                <LarTextField
                  label={`Nome de ${type.name}`}
                  defaultValue={type.name}
                  maxLength={40}
                  onBlur={(event) => change(type, event.target.value.trim(), String(type.notice_days))}
                />
              )}
              <LarTextField
                label={`Dias de aviso de ${type.name}`}
                inputMode="numeric"
                maxLength={3}
                defaultValue={String(type.notice_days)}
                onBlur={(event) => change(type, type.name, event.target.value)}
              />
              {me.role === 'admin' && !type.builtin && !used && (
                <LarButton variant="ghost" onClick={() => setRemoving(type)}>
                  Apagar {type.name}
                </LarButton>
              )}
            </li>
          );
        })}
      </ul>
      <form className="flex flex-wrap items-end gap-2" aria-label="Novo tipo" onSubmit={add}>
        <LarTextField label="Novo tipo" name="name" maxLength={40} required />
        <LarTextField
          label="Dias de aviso"
          name="notice"
          inputMode="numeric"
          maxLength={3}
          defaultValue={String(DEFAULT_NOTICE_DAYS)}
        />
        <LarButton type="submit">Criar</LarButton>
        <LarButton variant="ghost" onClick={onClose}>
          Fechar
        </LarButton>
      </form>
      {removing && (
        <ConfirmDialog
          title={`Apagar “${removing.name}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(() => deleteDocumentType(removing.id));
          }}
        >
          Nenhum documento usa este tipo.
        </ConfirmDialog>
      )}
    </LarCard>
  );
}
