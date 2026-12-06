/** As cinco cores de pessoa (docs/design/tokens.md, Pessoas). O anel é decorativo; a inicial identifica. */
export const PERSON_COLORS = {
  'person.1': { name: 'Âmbar', box: 'bg-pastel-butter text-on-pastel-butter ring-member-ochre', dot: 'bg-member-ochre' },
  'person.2': { name: 'Azul', box: 'bg-pastel-sky text-on-pastel-sky ring-member-river', dot: 'bg-member-river' },
  'person.3': { name: 'Verde', box: 'bg-pastel-sage text-on-pastel-sage ring-member-sage', dot: 'bg-member-sage' },
  'person.4': { name: 'Rosa', box: 'bg-pastel-lavender text-on-pastel-lavender ring-member-plum', dot: 'bg-member-plum' },
  'person.5': { name: 'Pêssego', box: 'bg-pastel-peach text-on-pastel-peach ring-member-apricot', dot: 'bg-member-apricot' },
} as const;

export type PersonColor = keyof typeof PERSON_COLORS;

export const personColor = (color: string) => PERSON_COLORS[color as PersonColor] ?? PERSON_COLORS['person.1'];
