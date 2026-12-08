// @vitest-environment happy-dom
// Documentos na web (docs/modulos/documentos.md).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentType, FamilyDocument, Me, Person } from '../src/api';
import { documentChanges, documentDraft, expiryOf, matches, sortDocuments } from '../src/document-rules';
import { DocumentsScreen } from '../src/documents';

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
  person_id: 'p-ana',
  type_id: 'cnh',
  number: '00123456789',
  expires_on: '2027-07-20',
};
const card: FamilyDocument = { id: 'd-rg', person_id: 'p-davi', type_id: 'rg', number: '12.345.678-9' };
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
    fireEvent.change(within(form).getByLabelText('De quem'), { target: { value: 'p-davi' } });
    fireEvent.change(within(form).getByLabelText('Tipo'), { target: { value: 'rg' } });
    fireEvent.change(within(form).getByLabelText('Número'), { target: { value: ' 987 ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls.some((one) => one.method === 'POST')).toBe(true));
    const sent = await calls.find((one) => one.method === 'POST')!.clone().json();
    expect(sent).toMatchObject({ person_id: 'p-davi', type_id: 'rg', number: '987', expires_on: null });
  });

  it('o filtro de quem não tem documento oferece adicionar', async () => {
    documents = [license];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Davi' }));
    expect(screen.getByText('Nada de Davi por aqui.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adicionar para Davi' })).toBeTruthy();
  });
});
