import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vaccination } from '../src/api';
import { doseChips, vaccineGroups } from '../src/vaccine-rules';

type Case = { name: string; dose: object; others?: object[]; chips: { status: string; text: string }[] };
const shared = JSON.parse(readFileSync(join(__dirname, '../../contract/fixtures/vaccines.json'), 'utf8')) as {
  today: string;
  cases: Case[];
};
const dose = (fields: object, id: string): Vaccination => ({ id, person_id: 'p', vaccine: 'Gripe', ...fields });

describe('chips da dose (casos comuns com o app)', () => {
  for (const one of shared.cases) {
    it(one.name, () => {
      const main = dose(one.dose, 'a');
      const all = [main, ...(one.others ?? []).map((other, i) => dose(other, `o${i}`))];
      expect(doseChips(main, all, shared.today).map(({ status, text }) => ({ status, text }))).toEqual(one.chips);
    });
  }
});

describe('agrupar e filtrar', () => {
  const doses = [
    dose({ vaccine: 'Dengue', calendar_key: 'dengue-1', due_on: '2027-07-21' }, 'd1'),
    dose({ vaccine: 'BCG', calendar_key: 'bcg', due_on: '2017-07-21' }, 'b'),
    dose({ vaccine: 'Dengue', calendar_key: 'dengue-2', due_on: '2027-10-21' }, 'd2'),
  ];
  it('agrupa por vacina, na ordem da primeira dose', () => {
    expect(vaccineGroups(doses, 'all', shared.today).map((group) => [group.vaccine, group.doses.length])).toEqual([
      ['BCG', 1],
      ['Dengue', 2],
    ]);
  });
  it('"Atrasadas" mostra só as atrasadas', () => {
    expect(vaccineGroups(doses, 'late', shared.today).map((group) => group.vaccine)).toEqual(['BCG']);
  });
});
