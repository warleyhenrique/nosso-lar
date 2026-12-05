// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Group, Me, Person, User } from '../src/api';
import { ageOn } from '../src/dates';
import { PeopleSection } from '../src/people';

const clara: Person = {
  id: '019c0000-0000-7000-8000-000000000003',
  name: 'Clara Souza',
  birth_date: '2017-07-21',
  kinship: 'filha',
  phone: '11 90000-0000',
  lives_here: true,
  color: 'person.1',
};

const ana: Person = { id: '019c0000-0000-7000-8000-000000000001', name: 'Ana Souza', color: 'person.2' };
const anaUser: User = {
  id: '019c0000-0000-7000-8000-00000000000a',
  person_id: ana.id,
  active: true,
  login: 'ana',
  role: 'admin',
};
const filhos: Group = {
  id: '019c0000-0000-7000-8000-0000000000f1',
  name: 'filhos',
  member_person_ids: [clara.id],
};
const me: Me = {
  user_id: anaUser.id,
  person_id: ana.id,
  login: 'ana',
  name: 'Ana',
  initial: 'A',
  color: 'person.2',
  role: 'admin',
  must_change_password: false,
};

let calls: Request[];
let answer: (request: Request) => Response;
const onExpired = vi.fn();

beforeEach(() => {
  // "Hoje" da família de exemplo.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2027, 5, 10, 9, 0));
  localStorage.clear();
  onExpired.mockClear();
  calls = [];
  answer = (request) => {
    if (request.method !== 'GET') return Response.json(clara);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/users')) return Response.json([anaUser]);
    return Response.json(path.endsWith('/groups') ? [filhos] : [ana, clara]);
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    return answer(request);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const open = async (role: Me['role'] = 'admin') => {
  render(<PeopleSection me={{ ...me, role }} onExpired={onExpired} />);
  await screen.findByText('filha');
};
const sent = (method: string) => calls.find((call) => call.method === method)!;
const detail = () => press('Clara');

describe('Família > Pessoas', () => {
  it('mostra nome, parentesco, idade, acesso e responsáveis', async () => {
    await open();
    expect(screen.getByRole('row', { name: /filha/ }).textContent).toContain('9 anos');
    expect(screen.getByRole('row', { name: /Ana/ }).textContent).toContain('Admin');
  });

  it('cria com só o que foi preenchido e a primeira cor livre', async () => {
    await open();
    press('Nova pessoa');
    type('Nome', 'Helena Prado');
    type('Apelido', 'Vó Helena');
    fireEvent.click(screen.getByLabelText('Mora na casa'));
    press('Salvar');

    await vi.waitFor(() => expect(sent('POST')).toBeTruthy());
    expect(await sent('POST').json()).toEqual({
      name: 'Helena Prado',
      nickname: 'Vó Helena',
      lives_here: false,
      color: 'person.3',
    });
  });

  it('edita mandando só o que mudou, com null no que foi apagado', async () => {
    await open();
    detail();
    press('Editar');
    type('Telefone', '');
    type('Apelido', 'Clarinha');
    press('Salvar');

    await vi.waitFor(() => expect(sent('PATCH')).toBeTruthy());
    expect(new URL(sent('PATCH').url).pathname).toBe(`/api/v1/people/${clara.id}`);
    expect(await sent('PATCH').json()).toEqual({ nickname: 'Clarinha', phone: null });
  });

  it('avisa da criança sem responsável e o admin escolhe', async () => {
    await open();
    detail();
    expect(screen.getByRole('alert').textContent).toContain(
      'Clara ainda não tem responsável. Os avisos dela não chegam a ninguém.',
    );
    press('Escolher');
    fireEvent.click(screen.getByLabelText('Ana'));
    press('Salvar');

    await vi.waitFor(() => expect(sent('PATCH')).toBeTruthy());
    expect(await sent('PATCH').json()).toEqual({ guardian_user_ids: [anaUser.id] });
  });

  it('quem não é admin não apaga nem escolhe responsáveis', async () => {
    await open('member');
    detail();
    expect(screen.queryByRole('button', { name: 'Apagar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Escolher' })).toBeNull();
  });

  it('só apaga depois de digitar o nome', async () => {
    await open();
    detail();
    press('Apagar');
    const confirm = () => screen.getAllByRole('button', { name: 'Apagar', hidden: true }).at(-1)!;
    expect((confirm() as HTMLButtonElement).disabled).toBe(true);
    type('Digite Clara Souza para confirmar', 'clara souza');
    fireEvent.click(confirm());

    await vi.waitFor(() => expect(sent('DELETE')).toBeTruthy());
    expect(new URL(sent('DELETE').url).pathname).toBe(`/api/v1/people/${clara.id}`);
  });

  it('com usuário ativo, explica em vez de pedir o nome', async () => {
    await open();
    press('Ana');
    press('Apagar');
    expect(screen.getByRole('alert').textContent).toContain('Desative o acesso de Ana antes de apagar.');
  });

  it('o grupo filtra a lista e se edita', async () => {
    await open();
    press('filhos');
    expect(screen.queryByRole('row', { name: /Ana/ })).toBeNull();
    press('Editar grupo');
    fireEvent.click(screen.getByLabelText('Ana'));
    press('Salvar');

    await vi.waitFor(() => expect(sent('PATCH')).toBeTruthy());
    expect(await sent('PATCH').json()).toMatchObject({ member_person_ids: [clara.id, ana.id] });
  });

  it('mostra o erro e mantém o formulário', async () => {
    await open();
    answer = () => Response.json({ error: 'invalid_request' }, { status: 400 });
    press('Nova pessoa');
    type('Nome', 'Davi Souza');
    press('Salvar');

    expect((await screen.findByRole('alert')).textContent).toContain('Algo deu errado');
    expect(screen.getByLabelText('Nome')).toBeTruthy();
  });

  it('com a sessão encerrada, volta para Entrar', async () => {
    answer = () => Response.json({ error: 'session_expired' }, { status: 401 });
    render(<PeopleSection me={me} onExpired={onExpired} />);
    await vi.waitFor(() => expect(onExpired).toHaveBeenCalled());
  });
});

describe('idade', () => {
  it.each([
    ['2017-07-21', '9 anos'],
    ['2022-11-05', '4 anos'],
    ['2027-01-01', '0 anos'],
    ['2026-06-10', '1 ano'],
    ['1959-01-30', '68 anos'],
  ])('de quem nasceu em %s é %s em 10/06/2027', (birth, age) => {
    expect(ageOn(birth, new Date(2027, 5, 10))).toBe(age);
  });
});
