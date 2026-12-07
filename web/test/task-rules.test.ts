// Os mesmos casos de TaskRulesTest.kt e TasksTextTest.kt do app: os dois têm de dar o mesmo.
import { describe, expect, it } from 'vitest';
import type { Group, Person, Tag, Task } from '../src/api';
import {
  allDoneToday,
  canUnmark,
  doneByText,
  doneEntries,
  draftFields,
  draftOf,
  dueText,
  homeToday,
  markFields,
  nothingWith,
  openSummary,
  orderTasks,
  overdue,
  sections,
  withTag,
} from '../src/task-rules';
import type { TaskDraft } from '../src/task-rules';

/** Quinta, 10/06/2027, 12:00 na casa (15:00 em UTC). */
const NOW = new Date('2027-06-10T15:00:00Z');

const task = (title: string, fields: Partial<Task> = {}): Task => ({ id: title, title, ...fields });
const people: Person[] = [
  { id: 'p-bruno', name: 'Bruno', nickname: 'Bruno' },
  { id: 'p-ana', name: 'Ana', nickname: 'Ana' },
  { id: 'p-helena', name: 'Helena', nickname: 'Helena', lives_here: false },
];
const groups: Group[] = [{ id: 'g-filhos', name: 'filhos' }];
const tags: Tag[] = [
  { id: 't-casa', name: 'casa', color: 'pastel-sage', builtin: true },
  { id: 't-escola', name: 'escola', color: 'pastel-peach', builtin: true },
];
const house = { people, groups, tags };
const titles = (list: Task[]) => list.map((item) => item.title);

describe('regras das Tarefas', () => {
  it('hoje é o dia da casa, não o do UTC', () => {
    const night = new Date('2027-06-11T02:30:00Z');
    expect(homeToday(night)).toBe('2027-06-10');
    expect(overdue(task('x', { due_date: '2027-06-10' }), night)).toBe(false);
    expect(canUnmark(task('x', { done_at: '2027-06-10T13:00:00Z' }), night)).toBe(true);
  });

  it('atrasada é antes de hoje, ou hoje com a hora passada', () => {
    expect(overdue(task('x', { due_date: '2027-06-09' }), NOW)).toBe(true);
    expect(overdue(task('x', { due_date: '2027-06-10' }), NOW)).toBe(false);
    expect(overdue(task('x', { due_date: '2027-06-10', due_time: '11:59' }), NOW)).toBe(true);
    expect(overdue(task('x', { due_date: '2027-06-10', due_time: '12:00' }), NOW)).toBe(false);
    expect(overdue(task('x'), NOW)).toBe(false);
    expect(overdue(task('x', { due_date: '2027-06-09', done_at: '2027-06-10T12:00:00Z' }), NOW)).toBe(false);
  });

  it('por data, a semana vai até domingo', () => {
    const open = [
      task('sem data'),
      task('depois', { due_date: '2027-06-14' }),
      task('domingo', { due_date: '2027-06-13' }),
      task('amanha', { due_date: '2027-06-11' }),
      task('hoje', { due_date: '2027-06-10' }),
      task('atrasada', { due_date: '2027-06-09' }),
    ];
    const blocks = sections('date', open, house, NOW, false);
    expect(blocks.map((block) => block.title)).toEqual([
      'Atrasadas',
      'Hoje',
      'Amanhã',
      'Esta semana',
      'Depois',
      'Sem data',
    ]);
    expect(titles(blocks.flatMap((block) => block.tasks))).toEqual([
      'atrasada',
      'hoje',
      'amanha',
      'domingo',
      'depois',
      'sem data',
    ]);
  });

  it('por pessoa: quem mora aqui, quem é de fora, grupos e "Sem dono"', () => {
    const open = [
      task('lixo', { assignee_person_id: 'p-bruno' }),
      task('cachorro', { assignee_group_id: 'g-filhos' }),
      task('conta'),
      task('de quem sumiu', { assignee_person_id: 'p-x' }),
      task('remédio', { assignee_person_id: 'p-helena' }),
    ];
    const blocks = sections('person', open, house, NOW, true);
    expect(blocks.map((block) => block.title)).toEqual(['Ana', 'Bruno', 'Helena', 'filhos', 'Sem dono']);
    expect(blocks[0]!.tasks).toEqual([]);
    expect(titles(blocks[4]!.tasks)).toEqual(['conta', 'de quem sumiu']);
    expect(sections('person', open, house, NOW, false).map((block) => block.title)).toEqual([
      'Bruno',
      'Helena',
      'filhos',
      'Sem dono',
    ]);
    // De fora e sem tarefa não aparece.
    expect(sections('person', [], house, NOW, true).map((block) => block.title)).toEqual(['Ana', 'Bruno']);
  });

  it('critério 6: por etiqueta junta as da escola', () => {
    const open = [
      task('Assinar a agenda escolar', { tag_ids: ['t-escola'] }),
      task('Arrumar a mochila', { tag_ids: ['t-escola', 't-casa'] }),
      task('Pagar a conta', { tag_ids: ['t-desconhecida'] }),
    ];
    const blocks = sections('tag', open, house, NOW, false);
    expect(blocks.map((block) => block.title)).toEqual(['casa', 'escola', 'Sem etiqueta']);
    expect(titles(blocks[1]!.tasks)).toEqual(['Arrumar a mochila', 'Assinar a agenda escolar']);
    expect(titles(blocks[2]!.tasks)).toEqual(['Pagar a conta']);
    expect(titles(withTag(open, 't-casa'))).toEqual(['Arrumar a mochila']);
  });

  it('feita fica 7 dias em "Feitas", e depois só no filtro', () => {
    const list = [
      task('velha', { done_at: '2027-06-03T15:00:00Z' }),
      task('no limite', { done_at: '2027-06-04T15:00:00Z' }),
      task('hoje', { done_at: '2027-06-10T14:00:00Z' }),
      task('aberta'),
    ];
    expect(titles(doneEntries(list, [], NOW, false).map((entry) => entry.task))).toEqual(['hoje', 'no limite']);
    expect(titles(doneEntries(list, [], NOW, true).map((entry) => entry.task))).toEqual(['hoje', 'no limite', 'velha']);
  });

  it('tudo feito por hoje', () => {
    const marked = task('feita', { done_at: '2027-06-10T14:00:00Z' });
    expect(allDoneToday([marked, task('depois', { due_date: '2027-06-11' })], NOW)).toBe(true);
    expect(allDoneToday([marked, task('de hoje', { due_date: '2027-06-10' })], NOW)).toBe(false);
    expect(allDoneToday([task('depois', { due_date: '2027-06-11' })], NOW)).toBe(false);
  });

  it('desmarcar só no mesmo dia, e marcar leva só a hora', () => {
    expect(canUnmark(task('x', { done_at: '2027-06-09T13:00:00Z' }), NOW)).toBe(false);
    expect(markFields(true, NOW)).toEqual({ done_at: '2027-06-10T15:00:00.000Z' });
    expect(markFields(false, NOW)).toEqual({ done_at: null });
  });

  it('na ordem por título o acento não vai para o fim', () => {
    const list = [task('Zerar a caixa'), task('Água nas plantas'), task('Banho no cachorro')];
    expect(titles(orderTasks(list))).toEqual(['Água nas plantas', 'Banho no cachorro', 'Zerar a caixa']);
  });

  it('tarefa nova leva só o preenchido, e a hora só com data', () => {
    const draft: TaskDraft = { ...draftOf(), title: ' Levar o lixo ', personId: 'p-bruno', time: '18:00' };
    expect(draftFields(null, draft)).toEqual({ title: 'Levar o lixo', assignee_person_id: 'p-bruno' });
  });

  it('editar leva só o que mudou, e quem faz em par', () => {
    const before = draftOf(task('x', { assignee_person_id: 'p-ana', due_date: '2027-06-11' }));
    expect(draftFields(before, before)).toEqual({});
    expect(draftFields(before, { ...before, personId: '', groupId: 'g-filhos' })).toEqual({
      assignee_person_id: null,
      assignee_group_id: 'g-filhos',
    });
    expect(draftFields(before, { ...before, date: '' })).toEqual({ due_date: null });
  });

  it('textos', () => {
    expect(dueText('2027-06-10', undefined, NOW)).toBe('hoje');
    expect(dueText('2027-06-11', '18:00', NOW)).toBe('amanhã às 18:00');
    expect(dueText('2027-06-09', undefined, NOW)).toBe('ontem');
    expect(dueText('2027-06-17', undefined, NOW)).toBe('qui, 17/06');
    expect(dueText('2028-01-03', undefined, NOW)).toBe('seg, 03/01/2028');
    expect([openSummary(0), openSummary(1), openSummary(3)]).toEqual(['Nenhuma aberta', '1 aberta', '3 abertas']);
    expect(nothingWith('Bruno')).toBe('Nada com Bruno.');
    expect([doneByText('Ana'), doneByText(undefined)]).toEqual(['feito por Ana', 'feita']);
  });
});
