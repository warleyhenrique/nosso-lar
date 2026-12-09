import { describe, expect, it } from 'vitest';
import type { Recurrence, SearchResult } from '../src/api';
import { detailText, groupResults, targetOf, termOf } from '../src/search-rules';

const hit = (fields: Partial<SearchResult> & Pick<SearchResult, 'kind'>): SearchResult => ({
  id: 'id-1',
  title: 'x',
  ...fields,
});

describe('regras da busca', () => {
  it('só busca com 2 letras ou mais, depois de tirar os espaços', () => {
    expect(termOf('a')).toBeNull();
    expect(termOf('  a  ')).toBeNull();
    expect(termOf(' ab ')).toBe('ab');
  });

  it('agrupa na ordem da barra e esconde grupo vazio', () => {
    const sections = groupResults([
      hit({ kind: 'document', id: 'd' }),
      hit({ kind: 'list_item', id: 'i' }),
      hit({ kind: 'event', id: 'e' }),
      hit({ kind: 'list', id: 'l' }),
    ]);
    expect(sections.map((one) => one.group.label)).toEqual(['Agenda', 'Listas', 'Documentos']);
    expect(sections[1]!.results.map((one) => one.id)).toEqual(['i', 'l']);
  });

  it('o item de lista leva à lista; o resto, ao próprio item', () => {
    expect(targetOf(hit({ kind: 'list_item', list_id: 'lista' }), '2027-06-10')).toEqual({ to: 'lists', id: 'lista' });
    expect(targetOf(hit({ kind: 'task' }), '2027-06-10')).toEqual({ to: 'tasks', id: 'id-1' });
    expect(targetOf(hit({ kind: 'person' }), '2027-06-10')).toEqual({ to: 'people', id: 'id-1' });
    expect(targetOf(hit({ kind: 'reminder' }), '2027-06-10')).toEqual({ to: 'reminders', id: 'id-1' });
    expect(targetOf(hit({ kind: 'document' }), '2027-06-10')).toEqual({ to: 'documents', id: 'id-1' });
  });

  it('evento: o dia dele; se repete, a próxima ocorrência de hoje em diante; se acabou, a última', () => {
    expect(targetOf(hit({ kind: 'event', date: '2027-06-15' }), '2027-06-10')).toEqual({
      to: 'agenda',
      id: 'id-1',
      date: '2027-06-15',
    });
    const weekly: Recurrence = { freq: 'weekly', interval: 1, byweekday: ['we', 'fr'], until: '2027-07-30' };
    // 09/06/2027 é quarta-feira.
    const series = hit({ kind: 'event', date: '2027-06-09', recurrence: weekly });
    expect(targetOf(series, '2027-06-10')).toMatchObject({ date: '2027-06-11' });
    expect(targetOf(series, '2027-06-11')).toMatchObject({ date: '2027-06-11' });
    expect(targetOf(series, '2028-01-01')).toMatchObject({ date: '2027-07-30' });
  });

  it('a linha de apoio junta o detalhe e a data', () => {
    expect(detailText(hit({ kind: 'task', date: '2027-07-15' }))).toBe('15/07/2027');
    expect(detailText(hit({ kind: 'document', detail: 'CNH · Ana', date: '2027-07-20' }))).toBe('CNH · Ana · 20/07/2027');
    expect(detailText(hit({ kind: 'person' }))).toBe('');
  });
});
