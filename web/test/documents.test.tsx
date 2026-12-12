// @vitest-environment happy-dom
// Documentos na web (docs/modulos/documentos.md).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentType, FamilyDocument, Me, Person } from '../src/api';
import { documentChanges, documentDraft, expiryOf, matches, peopleText, sortDocuments } from '../src/document-rules';
import { DocumentsScreen } from '../src/documents';
import { downloadAs, fitWithin, prepareFile } from '../src/file-rules';

// O que precisa de um navegador de verdade: desenhar a foto e o PDF.
vi.mock('../src/photo-canvas', () => ({
  decode: async () => ({ width: 4000, height: 3000 }),
  shrink: async (_image: unknown, width: number, height: number) =>
    new Blob([`${width}x${height}`], { type: 'image/jpeg' }),
}));
vi.mock('../src/file-pages', () => ({
  openPages: async () => ({ count: 1, draw: async () => {}, close: () => {} }),
}));

const types: DocumentType[] = [
  { id: 'rg', name: 'RG', notice_days: 30, builtin: true },
  { id: 'cnh', name: 'CNH', notice_days: 60, builtin: true },
];
const people: Person[] = [
  { id: 'p-ana', name: 'Ana Souza', lives_here: true },
  { id: 'p-davi', name: 'Davi Souza', lives_here: true },
];
const license: FamilyDocument = {
  id: 'd-cnh',
  person_ids: ['p-ana'],
  type_id: 'cnh',
  number: '00123456789',
  expires_on: '2027-07-20',
};
const card: FamilyDocument = { id: 'd-rg', person_ids: ['p-davi'], type_id: 'rg', number: '12.345.678-9' };
const me = { user_id: 'u-ana', name: 'Ana', role: 'admin' } as Me;

describe('regras de documento', () => {
  it('o chip segue a validade', () => {
    expect(expiryOf(license, types, '2027-05-20')?.text).toBe('válido');
    expect(expiryOf(license, types, '2027-06-10')).toEqual({ tone: 'warning', text: 'vence em 40 dias' });
    expect(expiryOf(license, types, '2027-07-20')?.text).toBe('vence hoje');
    expect(expiryOf(license, types, '2027-07-21')?.text).toBe('vencido');
    expect(expiryOf(card, types, '2027-06-10')).toBeUndefined();
  });

  it('a busca acha o número com ou sem pontos', () => {
    expect(matches(card, types, '123456789')).toBe(true);
    expect(matches(card, types, 'rg')).toBe(true);
    expect(matches(card, types, 'cnh')).toBe(false);
  });

  it('sem validade fica no fim nos dois sentidos', () => {
    const ids = (descending: boolean) =>
      sortDocuments([card, license], types, () => '', 'expiry', descending).map((one) => one.id);
    expect(ids(false)).toEqual(['d-cnh', 'd-rg']);
    expect(ids(true)).toEqual(['d-cnh', 'd-rg']);
  });

  it('os nomes juntos: um, dois e três', () => {
    expect(peopleText(['Ana'])).toBe('Ana');
    expect(peopleText(['Ana', 'Bruno'])).toBe('Ana e Bruno');
    expect(peopleText(['Ana', 'Bruno', 'Clara'])).toBe('Ana, Bruno e Clara');
  });

  it('a lista de pessoas só vai quando mudou', () => {
    const before = documentDraft(license);
    expect(documentChanges(before, { ...before, personIds: ['p-ana'] })).toEqual({});
    expect(documentChanges(before, { ...before, personIds: ['p-ana', 'p-davi'] })).toEqual({
      person_ids: ['p-ana', 'p-davi'],
    });
  });

  it('só vai o que mudou', () => {
    const before = documentDraft(license);
    expect(documentChanges(before, before)).toEqual({});
    expect(documentChanges(before, { ...before, number: ' ', notice: '90' })).toEqual({
      number: null,
      notice_days: 90,
    });
  });
});

describe('tela Documentos', () => {
  let calls: Request[];
  let documents: FamilyDocument[];

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2027-06-10T15:00:00Z'));
    calls = [];
    documents = [license, card];
    vi.stubGlobal('fetch', async (request: Request) => {
      calls.push(request.clone());
      const path = new URL(request.url).pathname;
      if (request.method === 'POST') return Response.json({ id: 'new' }, { status: 201 });
      if (path.endsWith('/documents')) return Response.json(documents);
      if (path.endsWith('/document-types')) return Response.json(types);
      if (path.endsWith('/people')) return Response.json(people);
      return Response.json([]);
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const show = () => render(<DocumentsScreen me={me} onExpired={() => {}} />);

  it('o cabeçalho que ordena tem área de toque de 44 px', async () => {
    show();
    const sort = await screen.findByRole('button', { name: 'Validade' });
    expect(sort.className).toContain('before:-inset-1');
  });

  it('a CNH da Ana aparece em "Vencendo" com 40 dias', async () => {
    show();
    const urgent = await screen.findByRole('region', { name: 'Vencendo' });
    expect(within(urgent).getByText('vence em 40 dias')).toBeTruthy();
    expect(within(urgent).getByRole('button', { name: 'CNH de Ana' })).toBeTruthy();
    expect(within(urgent).queryByText(/RG/)).toBeNull();
  });

  it('cria um documento: sem pessoa recusa, com tudo grava', async () => {
    documents = [];
    show();
    await screen.findByText('Nenhum documento ainda.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Novo documento' })[0]!);
    const form = screen.getByRole('form', { name: 'Novo documento' });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText('Escolha de quem é.')).toBeTruthy();
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Davi' }));
    fireEvent.change(within(form).getByLabelText('Tipo'), { target: { value: 'rg' } });
    fireEvent.change(within(form).getByLabelText('Número'), { target: { value: ' 987 ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'POST')).toBe(true));
    const sent = await calls.find((one) => one.method === 'POST')!.clone().json();
    expect(sent).toMatchObject({ person_ids: ['p-davi'], type_id: 'rg', number: '987', expires_on: null });
  });

  it('documento de duas pessoas: "De quem" junta os nomes, o filtro pega qualquer uma e "Toda a família" marca todas', async () => {
    documents = [{ ...license, person_ids: ['p-ana', 'p-davi'] }];
    show();
    const urgent = await screen.findByRole('region', { name: 'Vencendo' });
    expect(within(urgent).getByRole('button', { name: 'CNH de Ana e Davi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Davi' }));
    expect(within(screen.getByRole('table', { name: 'Documentos' })).getByText('Ana e Davi')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Novo documento' })[0]!);
    const form = screen.getByRole('form', { name: 'Novo documento' });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Toda a família' }));
    fireEvent.change(within(form).getByLabelText('Tipo'), { target: { value: 'rg' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'POST')).toBe(true));
    expect(await calls.find((one) => one.method === 'POST')!.clone().json()).toMatchObject({
      person_ids: ['p-ana', 'p-davi'],
    });
  });

  it('o filtro de quem não tem documento oferece adicionar', async () => {
    documents = [license];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Davi' }));
    expect(screen.getByText('Nada de Davi por aqui.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adicionar para Davi' })).toBeTruthy();
  });
});

describe('o que se aceita guardar', () => {
  const file = (type: string, size = 10) => new File([new Uint8Array(size)], ' Frente.x ', { type });

  it('o PDF vai como está, até 20 MB', async () => {
    expect(await prepareFile(file('application/pdf'))).toMatchObject({ name: 'Frente.x' });
    expect(await prepareFile(file('application/pdf', 21 * 1024 * 1024))).toEqual({
      problem: 'O arquivo tem 21 MB. O limite é 20 MB: tente uma foto ou um PDF menor.',
    });
  });

  it('a foto é reduzida a 2.560 px antes de subir', async () => {
    const prepared = await prepareFile(file('image/png'));
    if (prepared.problem !== undefined) throw new Error(prepared.problem);
    expect(await prepared.blob.text()).toBe('2560x1920');
    expect(fitWithin(800, 600, 2560)).toEqual({ width: 800, height: 600 });
  });

  it('o nome para baixar segue o conteúdo', () => {
    const bytes = (text: string) => new TextEncoder().encode(text).buffer;
    expect(downloadAs('Frente.png', bytes('%PDF-1.4'))).toEqual({ name: 'Frente.pdf', type: 'application/pdf' });
    expect(downloadAs('Frente', bytes('\u0000')).name).toBe('Frente.jpg');
  });

  it('outro tipo não entra', async () => {
    expect(await prepareFile(file('image/heic'))).toEqual({ problem: 'Só dá para guardar PDF, JPG ou PNG.' });
  });
});

describe('arquivos na tela Documentos', () => {
  const attachment = {
    id: 'a-cnh',
    owner_kind: 'document',
    owner_id: 'd-cnh',
    blob_id: 'a'.repeat(64),
    name: 'Frente',
    position: 0,
    mime: 'application/pdf',
    size: 1_258_291,
    previous_blob_id: 'b'.repeat(64),
  };
  let calls: Request[];
  let attachments: (typeof attachment)[];
  const asked = (method: string, end: string) =>
    calls.filter((one) => one.method === method && new URL(one.url).pathname.endsWith(end));

  beforeEach(() => {
    calls = [];
    attachments = [attachment];
    vi.stubGlobal('fetch', async (request: Request) => {
      calls.push(request.clone());
      const path = new URL(request.url).pathname;
      if (path.includes('/blobs/')) return new Response(null, { status: request.method === 'HEAD' ? 404 : 204 });
      if (request.method === 'POST') return Response.json({ id: 'new' }, { status: 201 });
      if (request.method === 'PATCH') return Response.json({});
      if (path.endsWith('/file')) return new Response('%PDF-1.4');
      if (path.endsWith('/documents')) return Response.json([license]);
      if (path.endsWith('/document-types')) return Response.json(types);
      if (path.endsWith('/people')) return Response.json(people);
      if (path.endsWith('/attachments')) return Response.json(attachments);
      return Response.json([]);
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = async (who: Me = { ...me, person_id: 'p-ana' }) => {
    render(<DocumentsScreen me={who} onExpired={() => {}} openId="d-cnh" />);
    return within(await screen.findByRole('region', { name: 'Arquivos' }));
  };

  it('o arquivo só é buscado quando alguém manda abrir', async () => {
    const files = await open();
    expect(files.getByText('PDF · 1,2 MB')).toBeTruthy();
    expect(asked('GET', '/file')).toHaveLength(0);
    fireEvent.click(files.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('region', { name: 'Visualizador' });
    await waitFor(() => expect(asked('GET', '/file')).toHaveLength(1));
    expect(new URL(asked('GET', '/file')[0]!.url).search).toBe('?version=current&purpose=open');
  });

  it('manter offline grava a marca de quem está usando', async () => {
    const files = await open();
    fireEvent.click(files.getByLabelText('Manter offline nos celulares de Ana'));
    await waitFor(() => expect(asked('POST', '/keep-offline')).toHaveLength(1));
    expect(await asked('POST', '/keep-offline')[0]!.json()).toEqual({ attachment_id: 'a-cnh' });
  });

  it('membro não vê quem abriu o documento de outro adulto', async () => {
    await open({ user_id: 'u-bruno', person_id: 'p-bruno', name: 'Bruno', role: 'member' } as Me);
    expect(screen.queryByRole('button', { name: 'Quem abriu' })).toBeNull();
  });

  it('não apaga a versão anterior que mudou com a página aberta', async () => {
    const files = await open();
    attachments = [{ ...attachment, previous_blob_id: 'c'.repeat(64) }];
    fireEvent.click(files.getByRole('button', { name: 'Apagar anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    await screen.findByText('A versão anterior mudou em outro aparelho. Confira antes de apagar.');
    expect(asked('PATCH', '/attachments/a-cnh')).toHaveLength(0);
  });

  const pick = (name: string, type: string) => new File(['%PDF-1.4'], name, { type });
  const choose = (label: string, ...chosen: File[]) =>
    fireEvent.change(screen.getByText(label).querySelector('input')!, { target: { files: chosen } });

  it('trocar manda só o arquivo novo; tirar pede confirmação', async () => {
    const files = await open();
    expect(screen.getByRole('button', { name: 'Quem abriu' })).toBeTruthy();
    choose('Trocar arquivo', pick('Nova.pdf', 'application/pdf'));
    await waitFor(() => expect(asked('PATCH', '/attachments/a-cnh')).toHaveLength(1));
    expect(Object.keys(await asked('PATCH', '/attachments/a-cnh')[0]!.json())).toEqual(['blob_id']);
    fireEvent.click(files.getByRole('button', { name: 'Tirar este arquivo' }));
    expect(asked('DELETE', '/attachments/a-cnh')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Tirar' }));
    await waitFor(() => expect(asked('DELETE', '/attachments/a-cnh')).toHaveLength(1));
  });

  it('o aviso de um arquivo recusado não some com o envio dos outros', async () => {
    await open();
    choose('Adicionar arquivo', pick('foto.heic', 'image/heic'), pick('Verso.pdf', 'application/pdf'));
    await screen.findByText(
      'foto.heic: Só dá para guardar PDF, JPG ou PNG. Os que vinham depois não foram enviados.',
    );
    expect(asked('POST', '/attachments')).toHaveLength(0);
  });

  it('o arquivo escolhido vira rascunho: os bytes, o documento e o anexo, nessa ordem', async () => {
    await open();
    const area = screen.getByRole('region', { name: 'Enviar arquivos' });
    const input = area.querySelector('input[type=file]')!;
    fireEvent.change(input, { target: { files: [new File(['%PDF-1.4'], 'RG.pdf', { type: 'application/pdf' })] } });
    const draft = within(screen.getByRole('group', { name: 'RG.pdf' }));
    fireEvent.click(draft.getByRole('button', { name: 'Guardar' }));
    expect(draft.getByText('Escolha de quem é.')).toBeTruthy();
    fireEvent.click(draft.getByRole('checkbox', { name: 'Davi' }));
    fireEvent.change(draft.getByLabelText('Tipo'), { target: { value: 'rg' } });
    fireEvent.click(draft.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'RG.pdf' })).toBeNull());
    const writes = calls.filter((one) => one.method === 'PUT' || one.method === 'POST');
    expect(writes.map((one) => `${one.method} ${new URL(one.url).pathname.split('/')[3]}`)).toEqual([
      'PUT blobs',
      'POST documents',
      'POST attachments',
    ]);
    expect(await writes[2]!.json()).toMatchObject({ owner_kind: 'document', owner_id: 'new', name: 'RG.pdf' });
  });
});
