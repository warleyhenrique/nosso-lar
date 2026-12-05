// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '../src/api';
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
  answer = (request) => (request.method === 'GET' ? Response.json([clara]) : Response.json(clara));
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
const open = async () => {
  render(<PeopleSection onExpired={onExpired} />);
  await screen.findByText('filha');
};
const sent = (method: string) => calls.find((call) => call.method === method)!;

describe('Família > Pessoas', () => {
  it('mostra nome, parentesco, idade e se mora na casa', async () => {
    await open();
    const row = screen.getByRole('row', { name: /filha/ });
    expect(row.textContent).toContain('Clara');
    expect(row.textContent).toContain('9 anos');
    expect(row.textContent).toContain('Mora aqui');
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
      color: 'person.2',
    });
  });

  it('edita mandando só o que mudou, com null no que foi apagado', async () => {
    await open();
    press('Editar');
    type('Telefone', '');
    type('Apelido', 'Clarinha');
    press('Salvar');

    await vi.waitFor(() => expect(sent('PATCH')).toBeTruthy());
    expect(new URL(sent('PATCH').url).pathname).toBe(`/api/v1/people/${clara.id}`);
    expect(await sent('PATCH').json()).toEqual({ nickname: 'Clarinha', phone: null });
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
    render(<PeopleSection onExpired={onExpired} />);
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
