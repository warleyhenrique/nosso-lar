// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
let events: object[];
let answer: (request: Request) => Response;
const onExpired = vi.fn();

beforeEach(() => {
  // "Hoje" da família de exemplo.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2027, 5, 10, 9, 0));
  localStorage.clear();
  onExpired.mockClear();
  calls = [];
  events = [];
  answer = (request) => {
    if (request.method !== 'GET') return Response.json(clara);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/users')) return Response.json([anaUser]);
    if (path.endsWith('/devices')) return Response.json([]);
    if (path.endsWith('/events')) return Response.json(events);
    if (path.endsWith('/event-exceptions')) return Response.json([]);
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
const pick = (name: string) => fireEvent.click(screen.getByRole('row', { name: new RegExp(name) }));
const detail = () => pick('Clara');
const row = (name: RegExp) => screen.getByRole('row', { name }).textContent;

describe('Família > Pessoas', () => {
  it('o detalhe mostra os próximos eventos da pessoa e o aniversário', async () => {
    events = [
      {
        id: 'prova',
        title: 'Prova de matemática',
        all_day: true,
        start_date: '2027-06-17',
        end_date: '2027-06-17',
        timezone: 'America/Sao_Paulo',
        participant_ids: [clara.id],
      },
    ];
    await open();
    detail();
    const items = within(screen.getByRole('list', { name: 'Próximos eventos' })).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Prova de matemáticaqui, 17/06 · Dia todo',
      'Aniversário de Clara · 10 anosqua, 21/07 · Dia todo',
    ]);
  });

  it('se a agenda falhar, só "Próximos eventos" some', async () => {
    const rest = answer;
    answer = (request) =>
      new URL(request.url).pathname.endsWith('/events')
        ? Response.json({ error: 'internal', message: 'x' }, { status: 500 })
        : rest(request);
    await open();
    expect(screen.queryByText('Próximos eventos')).toBeNull();
    expect(screen.getAllByText('Parentesco').length).toBeGreaterThan(0);
  });

  it('sem nada nem nascimento, "Nada marcado."', async () => {
    await open();
    pick('Ana');
    expect(screen.getByText('Nada marcado.')).toBeTruthy();
  });

  it('mostra nome, parentesco, idade, acesso e responsáveis', async () => {
    await open();
    expect(row(/filha/)).toContain('9 anos');
    expect(row(/filha/)).toContain('Sem login');
    expect(row(/filha/)).toContain('só cadastro');
    expect(row(/Ana/)).toContain('Admin');
    expect(row(/Ana/)).toContain('celular e web');
  });

  it('abre em quem está usando', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Ana Souza' })).toBeTruthy();
  });

  it('cria com só o que foi preenchido e a primeira cor livre', async () => {
    await open();
    press('Adicionar pessoa');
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
    press('Editar pessoa');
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
    pick('Ana');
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
    expect(await sent('PATCH').json()).toEqual({ member_person_ids: [clara.id, ana.id] });
  });

  it('mostra o erro e mantém o formulário', async () => {
    await open();
    answer = () => Response.json({ error: 'invalid_request' }, { status: 400 });
    press('Adicionar pessoa');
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

describe('Família > Acesso', () => {
  const brunoPerson: Person = { id: '019c0000-0000-7000-8000-000000000002', name: 'Bruno Souza' };
  const brunoUser: User = {
    id: '019c0000-0000-7000-8000-00000000000b',
    person_id: brunoPerson.id,
    active: true,
    login: 'bruno',
    role: 'member',
  };
  const home = (write: () => Response) => {
    answer = (request) => {
      const path = new URL(request.url).pathname;
      if (request.method !== 'GET') return write();
      if (path.endsWith('/users')) return Response.json([anaUser, brunoUser]);
      if (path.endsWith('/devices') || path.endsWith('/groups')) return Response.json([]);
      return Response.json([ana, brunoPerson, clara]);
    };
  };

  it('dá acesso e mostra a senha temporária', async () => {
    home(() => Response.json({ user: brunoUser, temporary_password: 'abcd-efgh-jkmn' }, { status: 201 }));
    await open();
    detail();
    press('Dar acesso');
    type('Login', 'clara');
    fireEvent.click(screen.getAllByRole('button', { name: 'Dar acesso' }).at(-1)!);
    expect(await screen.findByText('abcd-efgh-jkmn')).toBeTruthy();
    expect(await sent('POST').json()).toEqual({ person_id: clara.id, login: 'clara', role: 'member' });
  });

  it('explica o login repetido', async () => {
    home(() => Response.json({ error: 'login_taken' }, { status: 409 }));
    await open();
    detail();
    press('Dar acesso');
    type('Login', 'bruno');
    fireEvent.click(screen.getAllByRole('button', { name: 'Dar acesso' }).at(-1)!);
    expect(await screen.findByText('Esse login já é de outra pessoa.')).toBeTruthy();
  });

  it('critério 4: explica por que o último admin não pode virar membro', async () => {
    home(() => Response.json({ error: 'last_admin' }, { status: 409 }));
    await open();
    pick('Ana');
    press('Tornar membro');
    press('Deixar de ser admin');
    expect(await screen.findByText(/A casa precisa de pelo menos um admin/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Redefinir senha' })).toBeNull();
  });

  it('critério 2: Bruno (membro) não vê login, papel, acesso nem celulares da Ana', async () => {
    // Como a API responde a quem não é admin: sem login e sem papel.
    answer = (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/users'))
        return Response.json([anaUser, brunoUser].map(({ id, person_id, active }) => ({ id, person_id, active })));
      if (path.endsWith('/devices')) return Response.json([{ user_id: anaUser.id, name: 'Celular da Ana' }]);
      return Response.json(path.endsWith('/groups') ? [] : [ana, brunoPerson, clara]);
    };
    render(
      <PeopleSection
        me={{ ...me, role: 'member', user_id: brunoUser.id, person_id: brunoPerson.id }}
        onExpired={onExpired}
      />,
    );
    await screen.findByText('filha');
    pick('Ana');
    expect(row(/Ana/)).toContain('Com login');
    expect(screen.getByRole('columnheader', { name: 'Acesso' })).toBeTruthy();
    expect(screen.queryByText('Admin')).toBeNull();
    expect(screen.queryByText('Login', { selector: 'dt' })).toBeNull();
    expect(screen.queryByText('Redefinir senha')).toBeNull();
    expect(screen.queryByText('Celulares')).toBeNull();
    expect(screen.queryByText('Celular da Ana')).toBeNull();
  });

  it('desativado, pessoa de fora e responsável por, na tabela', async () => {
    answer = (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/users'))
        return Response.json([anaUser, { ...brunoUser, active: false }]);
      if (path.endsWith('/devices') || path.endsWith('/groups')) return Response.json([]);
      return Response.json([
        { ...ana, lives_here: false },
        brunoPerson,
        { ...clara, guardian_user_ids: [anaUser.id] },
      ]);
    };
    await open();
    expect(row(/Bruno/)).toContain('Membro');
    expect(row(/Bruno/)).toContain('desativado');
    expect(row(/Ana/)).toContain('Clara');
    expect(row(/Ana/)).toContain('web');
    expect(row(/Ana/)).not.toContain('celular e web');
  });

  it('o admin vê o login, o acesso e os celulares do outro', async () => {
    home(() => Response.json({}));
    await open();
    pick('Bruno');
    expect(screen.getByText('Login', { selector: 'dt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Redefinir senha' })).toBeTruthy();
    expect(screen.getByText('Celulares')).toBeTruthy();
  });
});
