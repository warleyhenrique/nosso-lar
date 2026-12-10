// Os arquivos de um documento na web (docs/modulos/documentos.md). Sem tela no Stitch.
// A web é só online: abrir busca o arquivo na casa, e é essa busca que entra no "Quem abriu".
import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  attachmentThumbUrl,
  createAttachment,
  createDocument,
  createKeepOffline,
  deleteAttachment,
  deleteKeepOffline,
  getAccessLog,
  listAttachments,
  readAttachment,
  updateAttachment,
  updateDocument,
  uploadBlob,
} from './api';
import type {
  AccessLogEntry,
  ApiError,
  Attachment,
  DocumentType,
  FamilyDocument,
  KeepOffline,
  Person,
  Result,
  User,
} from './api';
import { ConfirmDialog, LarButton, LarCard, LarCheckbox, LarSelect, LarTextField, ListRow, Notice } from './components';
import { documentCreate, emptyDraft } from './document-rules';
import { openPages } from './file-pages';
import type { Pages } from './file-pages';
import { ACCEPT, downloadAs, fileLabel, NOT_ACCEPTED, prepareFile, tooBig } from './file-rules';
import { errorMessage, OFFLINE } from './messages';
import { shownName } from './people';
import { cx } from './ui/cx';

const CANNOT_OPEN = 'Não deu para abrir esse arquivo agora. Tente de novo.';
const MOVED = 'A versão anterior mudou em outro aparelho. Confira antes de apagar.';

/** Grava, recarrega a tela e diz se deu certo. */
export type Run = (action: () => Promise<ApiError | null | undefined>) => Promise<boolean>;

export const filesOf = (attachments: Attachment[], documentId: string): Attachment[] =>
  attachments
    .filter((one) => one.owner_id === documentId)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

/** Confere, reduz e manda os bytes. `message` quando o problema é do arquivo; `error` quando é da casa. */
export async function send(
  file: File,
): Promise<{ blob_id: string; name: string } | { message: string } | { error: ApiError }> {
  const prepared = await prepareFile(file);
  if (prepared.problem !== undefined) return { message: prepared.problem };
  const uploaded = await uploadBlob(prepared.blob);
  if (!uploaded.error) return { blob_id: uploaded.data, name: prepared.name };
  if (uploaded.error.error === 'unsupported_type') return { message: NOT_ACCEPTED };
  if (uploaded.error.error === 'too_large') return { message: tooBig(prepared.blob.size) };
  return { error: uploaded.error };
}

export function FileButton({
  label,
  multiple = false,
  disabled,
  centered = false,
  onChoose,
}: {
  label: string;
  multiple?: boolean;
  disabled?: boolean;
  centered?: boolean;
  onChoose: (files: File[]) => void;
}) {
  return (
    <label
      className={cx(
        'relative inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-secondary-container px-5 text-label-lg text-on-secondary-container has-focus-visible:ring-2 has-focus-visible:ring-primary',
        centered ? 'self-center' : 'self-start',
        disabled && 'opacity-50',
      )}
    >
      {label}
      <input
        type="file"
        className="sr-only"
        accept={ACCEPT}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          // Escolher o mesmo arquivo de novo também conta.
          event.target.value = '';
          if (chosen.length) onChoose(chosen);
        }}
      />
    </label>
  );
}

/** `blob`: o que foi pedido. Se o anexo passa a apontar outro, o visualizador fecha. */
type Opened = { id: string; previous: boolean; blob: string };

const ZOOM = ['w-full', 'w-3/2', 'w-2/1'] as const;

function PageCanvas({
  pages,
  index,
  turns,
  zoom,
  onFail,
}: {
  pages: Pages;
  index: number;
  turns: number;
  zoom: number;
  onFail: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    pages.draw(index, canvas.current!, turns).catch(() => fail.current());
  }, [pages, index, turns]);
  return <canvas ref={canvas} className={cx('h-auto max-w-none', ZOOM[zoom])} aria-label={`Página ${index + 1}`} />;
}

export function FileViewer({
  attachment,
  previous,
  onClose,
  onExpired,
  onLocked,
}: {
  attachment: Attachment;
  previous: boolean;
  onClose: () => void;
  onExpired: () => void;
  /** Arquivo de saúde com a trava vencida: quem chama pede a senha. */
  onLocked?: () => void;
}) {
  const [pages, setPages] = useState<Pages | null>(null);
  const [content, setContent] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState('');
  const [turns, setTurns] = useState(0);
  const [zoom, setZoom] = useState(0);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const locked = useRef(onLocked);
  locked.current = onLocked;

  useEffect(() => {
    let alive = true;
    let opened: Pages | undefined;
    void (async () => {
      let bytes: ArrayBuffer;
      try {
        const result = await readAttachment(attachment.id, previous);
        if (result.error) {
          if (result.error.error === 'unauthenticated' || result.error.error === 'session_expired') expired.current();
          else if (result.error.error === 'health_locked' && locked.current) locked.current();
          else if (alive) setError(CANNOT_OPEN);
          return;
        }
        bytes = result.data;
      } catch {
        if (alive) setError(OFFLINE);
        return;
      }
      if (alive) setContent(bytes);
      try {
        // O pdf.js fica com os bytes que recebe: vai uma cópia.
        opened = await openPages(bytes.slice(0));
        if (alive) setPages(opened);
        else opened.close();
      } catch {
        if (alive) setError('Não deu para mostrar esse arquivo aqui. Use Baixar para abrir em outro programa.');
      }
    })();
    return () => {
      alive = false;
      opened?.close();
    };
  }, [attachment.id, previous]);

  /** Baixa o que já veio: não é abrir de novo. */
  function download() {
    const { name, type } = downloadAs(attachment.name, content!);
    const url = URL.createObjectURL(new Blob([content!], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-label="Visualizador" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 flex-1 font-display text-title-md text-on-surface">
          {attachment.name}
          {previous ? ' (versão anterior)' : ''}
        </h3>
        <LarButton size="sm" variant="ghost" disabled={!pages} onClick={() => setTurns((turns + 1) % 4)}>
          Girar
        </LarButton>
        <LarButton size="sm" variant="ghost" disabled={!pages} onClick={() => setZoom((zoom + 1) % ZOOM.length)}>
          Aproximar
        </LarButton>
        <LarButton size="sm" variant="ghost" disabled={!content} onClick={download}>
          Baixar
        </LarButton>
        <LarButton size="sm" variant="ghost" onClick={onClose}>
          Fechar arquivo
        </LarButton>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {!pages && !error && <p className="m-0 text-body-md text-on-surface-variant">Abrindo…</p>}
      {pages && (
        <div className="flex max-h-screen flex-col items-start gap-3 overflow-auto rounded-lg bg-surface-container p-2">
          {Array.from({ length: pages.count }, (_, index) => (
            <PageCanvas
              key={`${index}:${turns}`}
              pages={pages}
              index={index}
              turns={turns}
              zoom={zoom}
              onFail={() => setError(CANNOT_OPEN)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** A miniatura que a casa faz. Não conta como abertura. */
export function Thumb({ attachment }: { attachment: Attachment }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="size-20 shrink-0 rounded-md bg-surface-container" aria-hidden="true" />;
  return (
    <img
      className="size-20 shrink-0 rounded-md object-cover"
      src={attachmentThumbUrl(attachment.id, attachment.blob_id)}
      alt=""
      onError={() => setBroken(true)}
    />
  );
}

const brDay = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export function DocumentFiles({
  document,
  attachments,
  marks,
  myName,
  saving,
  run,
  onProblem,
  onExpired,
}: {
  document: FamilyDocument;
  attachments: Attachment[];
  marks: KeepOffline[];
  myName: string;
  saving: boolean;
  run: Run;
  onProblem: (message: string) => void;
  onExpired: () => void;
}) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [dropping, setDropping] = useState<Attachment | null>(null);
  const files = filesOf(attachments, document.id);
  const viewed = files.find(
    (one) => one.id === opened?.id && (opened.previous ? one.previous_blob_id : one.blob_id) === opened.blob,
  );

  async function put(file: File, write: (sent: { blob_id: string; name: string }) => Promise<ApiError | null>) {
    let message = '';
    const ok = await run(async () => {
      const sent = await send(file);
      if ('message' in sent) {
        message = sent.message;
        return null;
      }
      return 'error' in sent ? sent.error : write(sent);
    });
    if (message) onProblem(message);
    return { ok: ok && !message, message };
  }

  const add = async (chosen: File[]) => {
    for (const [index, file] of chosen.entries()) {
      const { ok, message } = await put(file, async (sent) => {
        const result = await createAttachment({ owner_kind: 'document', owner_id: document.id, ...sent });
        return result.error ?? null;
      });
      if (ok) continue;
      // Para no primeiro: o próximo envio apagaria o aviso deste.
      const rest = index + 1 < chosen.length ? ' Os que vinham depois não foram enviados.' : '';
      if (message) onProblem(`${file.name}: ${message}${rest}`);
      return;
    }
  };

  return (
    <section aria-label="Arquivos" className="flex flex-col gap-3">
      {files.map((file) => {
        const mark = marks.find((one) => one.attachment_id === file.id);
        return (
          <div key={file.id} className="flex flex-col gap-2 rounded-lg bg-surface-container-low p-3">
            <div className="flex items-center gap-3">
              <Thumb key={file.blob_id} attachment={file} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body-md text-on-surface">{file.name}</span>
                <span className="text-label-md text-on-surface-variant">{fileLabel(file.mime, file.size)}</span>
              </div>
              <LarButton
                size="sm"
                variant="secondary"
                onClick={() => setOpened({ id: file.id, previous: false, blob: file.blob_id })}
              >
                Abrir
              </LarButton>
            </div>
            <LarCheckbox
              label={`Manter offline nos celulares de ${myName}`}
              checked={!!mark}
              disabled={saving}
              onChange={() =>
                void run(async () => {
                  if (mark) return deleteKeepOffline(mark.id);
                  const result = await createKeepOffline({ attachment_id: file.id });
                  return result.error ?? null;
                })
              }
            />
            {file.previous_blob_id && (
              <div className="flex flex-wrap items-center gap-2 text-label-md text-on-surface-variant">
                <span className="flex-1">
                  Versão anterior{file.replaced_at ? `, trocada em ${brDay(file.replaced_at)}` : ''}
                </span>
                <LarButton
                  size="sm"
                  variant="ghost"
                  onClick={() => setOpened({ id: file.id, previous: true, blob: file.previous_blob_id! })}
                >
                  Abrir anterior
                </LarButton>
                <LarButton size="sm" variant="ghost" onClick={() => setDropping(file)}>
                  Apagar anterior
                </LarButton>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <FileButton
                label="Trocar arquivo"
                disabled={saving}
                onChoose={([chosen]) =>
                  void put(chosen!, (sent) => updateAttachment(file.id, { blob_id: sent.blob_id }))
                }
              />
              <LarButton size="sm" variant="ghost" onClick={() => setRemoving(file)}>
                Tirar este arquivo
              </LarButton>
            </div>
          </div>
        );
      })}
      <FileButton label="Adicionar arquivo" multiple disabled={saving} onChoose={(chosen) => void add(chosen)} />
      {viewed && opened && (
        <FileViewer
          key={`${opened.id}:${opened.previous}:${opened.blob}`}
          attachment={viewed}
          previous={opened.previous}
          onClose={() => setOpened(null)}
          onExpired={onExpired}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Tirar “${removing.name}”?`}
          action="Tirar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(() => deleteAttachment(removing.id));
          }}
        >
          O arquivo e a versão anterior somem do servidor e dos celulares. Não dá para desfazer.
        </ConfirmDialog>
      )}
      {dropping && (
        <ConfirmDialog
          title="Apagar a versão anterior?"
          action="Apagar"
          onCancel={() => setDropping(null)}
          onConfirm={() => {
            setDropping(null);
            let moved = false;
            void run(async () => {
              // Um celular pode ter trocado o arquivo com esta página aberta: apagar não tem volta.
              const now = await listAttachments();
              if (now.error) return now.error;
              const current = now.data.find((one) => one.id === dropping.id);
              moved = current?.previous_blob_id !== dropping.previous_blob_id;
              return moved ? null : updateAttachment(dropping.id, { previous_blob_id: null });
            }).then(() => moved && onProblem(MOVED));
          }}
        >
          Some do servidor e dos celulares. Não dá para desfazer.
        </ConfirmDialog>
      )}
    </section>
  );
}

/** "Renovar": a validade nova e o arquivo novo, juntos. */
export function RenewPanel({
  document,
  attachments,
  saving,
  run,
  onProblem,
  onClose,
}: {
  document: FamilyDocument;
  attachments: Attachment[];
  saving: boolean;
  run: Run;
  onProblem: (message: string) => void;
  onClose: () => void;
}) {
  const files = filesOf(attachments, document.id);
  // Como estava ao abrir: salvar não desfaz a validade que outro aparelho mudou nesse meio tempo.
  const [before] = useState(document.expires_on ?? '');
  const [expires, setExpires] = useState(before);
  const [which, setWhich] = useState(files[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  // Tirado por outro aparelho: não se troca outro no lugar sem a pessoa escolher.
  const target = files.find((one) => one.id === which);
  const unchosen = !!file && files.length > 0 && !target;

  async function save() {
    let message = '';
    const ok = await run(async () => {
      // O arquivo vai primeiro: se ele não serve, a validade não muda sozinha.
      if (file) {
        const sent = await send(file);
        if ('message' in sent) {
          message = sent.message;
          return null;
        }
        if ('error' in sent) return sent.error;
        const problem = target
          ? await updateAttachment(target.id, { blob_id: sent.blob_id })
          : ((await createAttachment({ owner_kind: 'document', owner_id: document.id, ...sent })).error ?? null);
        if (problem) return problem;
      }
      if (expires === before) return null;
      return updateDocument(document.id, { expires_on: expires || null });
    });
    if (message) onProblem(message);
    else if (ok) onClose();
  }

  return (
    <LarCard className="flex flex-col gap-3" padding="lg" aria-label="Renovar">
      <h3 className="m-0 font-display text-title-md text-on-surface">Renovar</h3>
      <LarTextField
        label="Nova validade"
        type="date"
        value={expires}
        onChange={(event) => setExpires(event.target.value)}
      />
      {(files.length > 1 || (files.length > 0 && !target)) && (
        <LarSelect label="Qual arquivo trocar" value={which} onChange={(event) => setWhich(event.target.value)}>
          <option value="">Escolha</option>
          {files.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </LarSelect>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <FileButton label="Arquivo novo (se quiser)" onChoose={([chosen]) => setFile(chosen!)} />
        {file && <span className="text-label-md text-on-surface-variant">{file.name}</span>}
      </div>
      <div className="flex gap-2">
        <LarButton disabled={saving || unchosen} onClick={() => void save()}>
          Salvar renovação
        </LarButton>
        <LarButton variant="ghost" onClick={onClose}>
          Cancelar
        </LarButton>
      </div>
    </LarCard>
  );
}

const CLOCK = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
});

/** "Quem abriu": as aberturas e, à parte, quem baixou para manter offline. */
export function AccessLog({
  documentId,
  users,
  people,
  onExpired,
  load = getAccessLog,
  onLocked,
}: {
  documentId: string;
  users: User[];
  people: Person[];
  onExpired: () => void;
  /** De onde vem o histórico: o do documento, ou o do exame. */
  load?: (id: string) => Promise<Result<AccessLogEntry[]>>;
  /** A trava da saúde venceu: quem chama pede a senha de novo. */
  onLocked?: () => void;
}) {
  const [entries, setEntries] = useState<AccessLogEntry[] | null>(null);
  const [error, setError] = useState('');
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const locked = useRef(onLocked);
  locked.current = onLocked;

  useEffect(() => {
    let alive = true;
    load(documentId).then(
      (result) => {
        if (!alive) return;
        if (!result.error) setEntries(result.data);
        else if (result.error.error === 'unauthenticated' || result.error.error === 'session_expired') expired.current();
        else if (result.error.error === 'health_locked' && locked.current) locked.current();
        else setError(errorMessage(result.error));
      },
      () => alive && setError(OFFLINE),
    );
    return () => {
      alive = false;
    };
  }, [documentId, load]);

  const who = (userId: string) => {
    const person = users.find((one) => one.id === userId)?.person_id;
    const found = people.find((one) => one.id === person);
    return found ? shownName(found) : 'Alguém';
  };
  const detail = (entry: AccessLogEntry) =>
    `${entry.device_name ?? 'Pela web'} · ${CLOCK.format(new Date(entry.at))} · ${entry.attachment_name ?? 'arquivo já tirado'}${
      entry.version === 'previous' ? ' (versão anterior)' : ''
    }`;
  const list = (found: AccessLogEntry[]) =>
    found.map((entry, index) => (
      <ListRow key={`${entry.at}:${index}`} title={who(entry.user_id)} support={detail(entry)} />
    ));

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!entries) return <p className="m-0 text-body-md text-on-surface-variant">Consultando a casa…</p>;
  const downloads = entries.filter((one) => one.action === 'downloaded');
  return (
    <section aria-label="Quem abriu" className="flex flex-col gap-2">
      <h3 className="m-0 font-display text-title-md text-on-surface">Quem abriu</h3>
      {!entries.length && <p className="m-0 text-body-md text-on-surface-variant">Ninguém abriu ainda.</p>}
      {list(entries.filter((one) => one.action === 'opened'))}
      {downloads.length > 0 && (
        <>
          <h4 className="m-0 text-label-lg text-on-surface">Baixaram para manter offline</h4>
          {list(downloads)}
        </>
      )}
    </section>
  );
}

/** De quem é o documento: uma caixa por pessoa e "Toda a família", que marca as pessoas de agora. */
export function PeopleChoice({
  people,
  value,
  disabled,
  onChange,
}: {
  people: Person[];
  value: string[];
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((one) => one !== id) : [...value, id]);
  const everyone = people.length > 0 && people.every((one) => value.includes(one.id));
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" disabled={disabled}>
      <legend className="p-0 text-label-lg text-on-surface">De quem</legend>
      <div className="flex flex-wrap gap-x-4">
        {people.map((one) => (
          <LarCheckbox
            key={one.id}
            label={shownName(one)}
            checked={value.includes(one.id)}
            onChange={() => toggle(one.id)}
          />
        ))}
        <LarCheckbox
          label="Toda a família"
          checked={everyone}
          onChange={() => onChange(everyone ? [] : people.map((one) => one.id))}
        />
      </div>
    </fieldset>
  );
}

type Draft = { key: number; file: File; personIds: string[]; typeId: string; documentId?: string; problem?: string };

/** Área de envio: cada arquivo arrastado vira um rascunho de documento. */
export function DropArea({
  people,
  types,
  person,
  run,
}: {
  people: Person[];
  types: DocumentType[];
  /** O filtro da tela: começa marcado nos rascunhos. */
  person: string;
  run: Run;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const next = useRef(0);

  // Soltar um arquivo fora da área não pode trocar a página por ele.
  useEffect(() => {
    const keep = (event: Event) => event.preventDefault();
    window.addEventListener('dragover', keep);
    window.addEventListener('drop', keep);
    return () => {
      window.removeEventListener('dragover', keep);
      window.removeEventListener('drop', keep);
    };
  }, []);

  const add = (files: File[]) =>
    setDrafts((old) => [...old, ...files.map((file) => ({ key: ++next.current, file, personIds: person ? [person] : [], typeId: '' }))]);
  const change = (key: number, fields: Partial<Draft>) =>
    setDrafts((old) => old.map((one) => (one.key === key ? { ...one, ...fields } : one)));
  const remove = (key: number) => setDrafts((old) => old.filter((one) => one.key !== key));

  async function keep(draft: Draft) {
    if (!draft.personIds.length) return change(draft.key, { problem: 'Escolha de quem é.' });
    if (!draft.typeId) return change(draft.key, { problem: 'Escolha o tipo.' });
    setBusy(draft.key);
    let message = '';
    const ok = await run(async () => {
      const sent = await send(draft.file);
      if ('message' in sent) {
        message = sent.message;
        return null;
      }
      if ('error' in sent) return sent.error;
      // Se o anexo falhar, tentar de novo não cria outro documento.
      let documentId = draft.documentId;
      if (!documentId) {
        const created = await createDocument(
          documentCreate({ ...emptyDraft(draft.personIds), typeId: draft.typeId }),
        );
        if (created.error) return created.error;
        documentId = created.data.id;
        change(draft.key, { documentId });
      }
      const result = await createAttachment({ owner_kind: 'document', owner_id: documentId, ...sent });
      return result.error ?? null;
    });
    setBusy(null);
    if (message) change(draft.key, { problem: message });
    else if (ok) remove(draft.key);
  }

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    add([...event.dataTransfer.files]);
  };

  return (
    <LarCard className="flex flex-col gap-3" padding="lg" aria-label="Enviar arquivos">
      <div
        className={cx(
          'flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-outline-variant p-4 text-center',
          over && 'bg-surface-container',
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <p className="m-0 text-body-md text-on-surface-variant">
          Arraste PDFs ou fotos para cá. Cada arquivo vira um documento.
        </p>
        <FileButton label="Escolher arquivos" multiple centered onChoose={add} />
      </div>
      {drafts.map((draft) => (
        <div key={draft.key} role="group" aria-label={draft.file.name} className="flex flex-wrap items-end gap-2">
          <span className="min-w-40 flex-1 truncate pb-3 text-body-md text-on-surface">{draft.file.name}</span>
          <PeopleChoice
            people={people}
            disabled={!!draft.documentId}
            value={draft.personIds}
            onChange={(personIds) => change(draft.key, { personIds, problem: undefined })}
          />
          <LarSelect
            label="Tipo"
            disabled={!!draft.documentId}
            value={draft.typeId}
            onChange={(event) => change(draft.key, { typeId: event.target.value, problem: undefined })}
          >
            <option value="">Escolha</option>
            {types.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </LarSelect>
          <LarButton disabled={busy !== null} onClick={() => void keep(draft)}>
            Guardar
          </LarButton>
          <LarButton variant="ghost" disabled={busy === draft.key} onClick={() => remove(draft.key)}>
            Descartar
          </LarButton>
          {draft.problem && <Notice kind="error">{draft.problem}</Notice>}
          {draft.documentId && busy !== draft.key && (
            <Notice kind="attention">
              O documento já foi criado, sem o arquivo. Guardar tenta o arquivo de novo; Descartar deixa o documento
              sem ele.
            </Notice>
          )}
        </div>
      ))}
    </LarCard>
  );
}
