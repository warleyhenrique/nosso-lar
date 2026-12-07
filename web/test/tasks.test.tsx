// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Group, Person, Tag, Task, TaskCompletion, User } from '../src/api';
import { TasksScreen } from '../src/tasks';

const id = (n: number) => `019c0000-0000-7000-8000-00000000f${String(n).padStart(3, '0')}`;
const person = (n: number, name: string): Person => ({ id: id(n), name, nickname: name, lives_here: true });
const ana = person(1, 'Ana');
const bruno = person(2, 'Bruno');
const clara = person(3, 'Clara');
const davi = person(4, 'Davi');
const children: Group = { id: id(10), name: 'filhos' };
const school: Tag = { id: id(20), name: 'escola', color: 'pastel-peach', builtin: true };
const home: Tag = { id: id(21), name: 'casa', color: 'pastel-sage', builtin: true };
const anaUser: User = { id: id(30), person_id: ana.id, login: 'ana', role: 'admin', active: true } as User;

/** Quinta, 10/06/2027, 12:00 na casa. */
const NOW = new Date('2027-06-10T15:00:00Z');

const sign: Task = {
  id: id(40),
  title: 'Assinar a agenda escolar',
  assignee_person_id: ana.id,
  due_date: '2027-06-11',
  tag_ids: [school.id],
};
const bag: Task = { id: id(41), title: 'Arrumar a mochila', assignee_person_id: clara.id, tag_ids: [school.id] };
const dog: Task = { id: id(42), title: 'Dar comida ao cachorro', assignee_group_id: children.id, tag_ids: [home.id] };

let tasks: Task[];
let completions: TaskCompletion[];
let calls: Request[];
let patch: (body: Partial<Task>, taskId: string) => Response;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  localStorage.clear();
  calls = [];
  tasks = [sign, bag, dog];
  completions = [];
  // A casa grava quem marcou.
  patch = (body, taskId) => {
    tasks = tasks.map((task) => {
      if (task.id !== taskId) return task;
      const next = { ...task, ...body, ...(body.done_at && { done_by: anaUser.id }) };
      return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null)) as Task;
    });
    return Response.json(tasks.find((task) => task.id === taskId));
  };
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    const path = new URL(request.url).pathname;
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method === 'PATCH') return patch(await request.json(), path.split('/').pop()!);
    if (request.method === 'POST') return Response.json({ id: id(99), title: 'x' }, { status: 201 });
    if (path.endsWith('/tasks')) return Response.json(tasks);
    if (path.endsWith('/task-completions')) return Response.json(completions);
    if (path.endsWith('/tags')) return Response.json([home, school]);
    if (path.endsWith('/people')) return Response.json([ana, bruno, clara, davi]);
    if (path.endsWith('/groups')) return Response.json([children]);
    return Response.json([anaUser]);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = async () => {
  render(<TasksScreen onExpired={() => {}} />);
  await screen.findByRole('heading', { name: 'Tarefas' });
};
const sent = (method: string) => calls.filter((call) => call.method === method);
const body = async (method: string) => {
  await vi.waitFor(() => expect(sent(method)).toHaveLength(1));
  return sent(method)[0]!.clone().json();
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (title: string) => fireEvent.click(screen.getByText(title));
const box = (title: string) => screen.getByRole('checkbox', { name: `Feita: ${title}` });
const block = (name: string) => screen.getByRole('rowheader', { name }).closest('tbody')!;

describe('Tarefas', () => {
  it('sem nenhuma, convida a criar', async () => {
    tasks = [];
    await open();
    screen.getByRole('heading', { name: 'Nenhuma tarefa' });
    screen.getByText('Comece pelo que se repete: lixo, contas, mochila.');
    expect(screen.getAllByRole('button', { name: 'Nova tarefa' })).toHaveLength(2);
  });

  it('por pessoa mostra quem mora aqui mesmo sem tarefa', async () => {
    await open();
    expect(block('Davi').textContent).toContain('Nada com Davi.');
    expect(block('filhos').textContent).toContain('Dar comida ao cachorro');
  });

  it('critério 6: por etiqueta, "escola" tem as duas', async () => {
    await open();
    press('Por etiqueta');
    expect(block('escola').textContent).toContain('Assinar a agenda escolar');
    expect(block('escola').textContent).toContain('Arrumar a mochila');
    expect(block('casa').textContent).not.toContain('mochila');
  });

  it('o filtro de etiqueta vale e esconde quem não tem tarefa', async () => {
    await open();
    press('casa');
    expect(screen.queryByText('Arrumar a mochila')).toBeNull();
    expect(screen.queryByText('Nada com Davi.')).toBeNull();
  });

  it('critério 3 sem repetição: marcar a do grupo mostra "feito por Ana"', async () => {
    await open();
    fireEvent.click(box('Dar comida ao cachorro'));
    expect(await body('PATCH')).toEqual({ done_at: expect.stringMatching(/^2027-06-10T15:00:/) });
    await screen.findByText('feito por Ana');
    expect(box('Dar comida ao cachorro').getAttribute('aria-checked')).toBe('true');
    screen.getByText('Feitas (1)');
  });

  it('critério 7: editar o título não manda a marcação', async () => {
    await open();
    choose('Arrumar a mochila');
    press('Editar');
    // Enquanto o formulário está aberto, um celular marca a tarefa.
    tasks = [{ ...bag, done_at: NOW.toISOString(), done_by: anaUser.id }, sign, dog];
    type('Título', 'Arrumar a mochila de natação');
    press('Salvar tarefa');
    expect(await body('PATCH')).toEqual({ title: 'Arrumar a mochila de natação' });
    await screen.findByRole('checkbox', { name: 'Feita: Arrumar a mochila de natação', checked: true });
  });

  it('trocar quem faz de pessoa para grupo manda os dois', async () => {
    await open();
    choose('Arrumar a mochila');
    press('Editar');
    type('Quem faz', `group:${children.id}`);
    press('Salvar tarefa');
    expect(await body('PATCH')).toEqual({ assignee_person_id: null, assignee_group_id: children.id });
  });

  it('nova tarefa leva só o preenchido, e a hora só vale com data', async () => {
    await open();
    press('Nova tarefa');
    const time = screen.getByLabelText('Hora') as HTMLInputElement;
    expect(time.disabled).toBe(true);
    type('Título', 'Levar o lixo');
    type('Quem faz', `person:${bruno.id}`);
    type('Prazo', '2027-06-10');
    expect(time.disabled).toBe(false);
    type('Hora', '18:00');
    fireEvent.click(screen.getByLabelText('casa'));
    press('Salvar tarefa');
    expect(await body('POST')).toEqual({
      title: 'Levar o lixo',
      assignee_person_id: bruno.id,
      due_date: '2027-06-10',
      due_time: '18:00',
      tag_ids: [home.id],
    });
  });

  it('atrasada diz que está atrasada, não só pela cor', async () => {
    tasks = [{ ...sign, due_date: '2027-06-09' }];
    await open();
    screen.getByText('Atrasada: ontem');
  });

  it('desmarca a feita hoje; a de ontem não', async () => {
    tasks = [
      { ...bag, done_at: '2027-06-10T13:00:00Z' },
      { ...sign, done_at: '2027-06-09T13:00:00Z' },
    ];
    await open();
    expect((box('Assinar a agenda escolar') as HTMLButtonElement).disabled).toBe(true);
    choose('Assinar a agenda escolar');
    expect(screen.queryByRole('button', { name: 'Desmarcar' })).toBeNull();
    choose('Arrumar a mochila');
    press('Desmarcar');
    expect(await body('PATCH')).toEqual({ done_at: null });
  });

  it('se o dia virou, a casa recusa desmarcar e a tela diz por quê', async () => {
    tasks = [{ ...bag, done_at: '2027-06-10T13:00:00Z' }];
    patch = () => Response.json({ error: 'invalid' }, { status: 400 });
    await open();
    fireEvent.click(box('Arrumar a mochila'));
    await screen.findByText('Só dá para desmarcar no mesmo dia.');
  });

  it('feita há mais de 7 dias só aparece no filtro "Feitas"', async () => {
    tasks = [sign, { ...bag, done_at: '2027-06-01T13:00:00Z' }];
    await open();
    expect(screen.queryByText('Arrumar a mochila')).toBeNull();
    press('Feitas');
    screen.getByText('Arrumar a mochila');
    expect(screen.queryByText('Assinar a agenda escolar')).toBeNull();
  });

  it('sem nada aberto, o cartão não fica em branco', async () => {
    tasks = [{ ...bag, done_at: '2027-06-01T13:00:00Z' }];
    await open();
    press('Por data');
    screen.getByText('Nenhuma tarefa aberta.');
  });

  it('título só de espaços não passa pelo campo', async () => {
    await open();
    press('Nova tarefa');
    type('Título', '   ');
    expect((screen.getByLabelText('Título') as HTMLInputElement).validity.valid).toBe(false);
  });

  it('apagar pede confirmação', async () => {
    await open();
    choose('Arrumar a mochila');
    press('Apagar');
    expect(sent('DELETE')).toHaveLength(0);
    const dialog = screen.getByRole('dialog', { hidden: true });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apagar', hidden: true }));
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(sent('DELETE')[0]!.url).toContain(bag.id);
  });
});

describe('Tarefas que repetem', () => {
  const trash: Task = {
    id: id(50),
    title: 'Levar o lixo',
    due_date: '2027-06-09',
    recurrence: { freq: 'daily', interval: 1 },
  };

  beforeEach(() => {
    tasks = [trash];
  });

  it('marcar cria a conclusão da ocorrência aberta', async () => {
    await open();
    screen.getByText('Todo dia');
    fireEvent.click(box('Levar o lixo'));
    expect(await body('POST')).toEqual({ task_id: trash.id, occurrence_date: '2027-06-09', skipped: false });
    expect(sent('PATCH')).toHaveLength(0);
  });

  it('o detalhe pula a ocorrência', async () => {
    await open();
    choose('Levar o lixo');
    screen.getByText('Repetição');
    press('Pular esta');
    expect(await body('POST')).toEqual({ task_id: trash.id, occurrence_date: '2027-06-09', skipped: true });
  });

  it('"Feitas" tem a conclusão, e desmarcar a apaga', async () => {
    completions = [
      {
        id: id(60),
        task_id: trash.id,
        occurrence_date: '2027-06-09',
        skipped: false,
        done_at: '2027-06-10T14:00:00Z',
        done_by: anaUser.id,
      },
    ];
    await open();
    screen.getByText('Feitas (1)');
    screen.getByText('feito por Ana');
    const marked = screen
      .getAllByRole('checkbox', { name: 'Feita: Levar o lixo' })
      .find((item) => item.getAttribute('aria-checked') === 'true')!;
    fireEvent.click(marked);
    await vi.waitFor(() => expect(sent('DELETE')).toHaveLength(1));
    expect(sent('DELETE')[0]!.url).toContain(`/task-completions/${id(60)}`);
  });

  it('escolher uma repetição sem prazo começa hoje', async () => {
    await open();
    press('Nova tarefa');
    type('Título', 'Regar as plantas');
    type('Repetição', 'weekly');
    expect((screen.getByLabelText('Prazo') as HTMLInputElement).value).toBe('2027-06-10');
    press('Salvar tarefa');
    expect(await body('POST')).toEqual({
      title: 'Regar as plantas',
      due_date: '2027-06-10',
      recurrence: { freq: 'weekly', interval: 1 },
    });
  });
});
