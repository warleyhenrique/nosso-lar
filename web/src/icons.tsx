// Ícones Material Symbols Outlined, empacotados (ADR 0039, docs/design/tokens.md, Ícones).
// O glifo sai de `::before` com o nome em `data-icon`: o nome do símbolo nunca entra no texto da página.
/** Nome na tela → nome do símbolo Material. Um ícone novo entra aqui quando a primeira tela precisa dele. */
const SYMBOLS = {
  today: 'today',
  agenda: 'calendar_month',
  lists: 'checklist',
  health: 'favorite',
  more: 'more_horiz',
  document: 'description',
  family: 'group',
  reminder: 'notifications',
  shopping: 'shopping_cart',
  cart: 'shopping_cart',
  list: 'list',
  pill: 'medication',
  gift: 'redeem',
  suitcase: 'luggage',
  home: 'home',
  repeat: 'repeat',
  time: 'schedule',
  photo: 'photo_camera',
  offline: 'cloud_off',
  sync: 'sync',
  server: 'dns',
  vpn: 'vpn_key',
  lock: 'lock',
  show: 'visibility',
  hide: 'visibility_off',
  edit: 'edit',
  search: 'search',
  attention: 'warning',
  settings: 'settings',
  copy: 'content_copy',
  add: 'add',
  done: 'check',
  logout: 'logout',
  share: 'share',
  print: 'print',
  options: 'more_horiz',
  close: 'close',
  next: 'chevron_right',
  back: 'arrow_back',
  star: 'star',
  info: 'info',
  delete: 'delete',
  person: 'person',
  phone: 'smartphone',
  tasks: 'task_alt',
  brand: 'cottage',
  cake: 'cake',
  menu: 'menu',
} as const;

export type IconName = keyof typeof SYMBOLS;
export type IconSize = 14 | 16 | 18 | 20 | 22 | 24 | 32 | 48;

/** Sempre decorativo: o nome fica no texto ao lado ou no `aria-label` do botão. */
export function Icon({ name, size = 20, filled = false }: { name: IconName; size?: IconSize; filled?: boolean }) {
  return (
    <span
      className={`material-symbols-outlined shrink-0 icon-${size}${filled ? ' icon-fill' : ''}`}
      data-icon={SYMBOLS[name]}
      aria-hidden="true"
    />
  );
}

/** A placa da marca: a casinha (`cottage`) em branco sobre `primary-container` (tokens.md, Marca). */
export function BrandMark({ size = 40 }: { size?: 40 | 48 }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-lg bg-primary-container text-on-primary-container ${size === 48 ? 'size-12' : 'size-10'}`}
      aria-hidden="true"
    >
      <Icon name="brand" size={size === 48 ? 32 : 24} filled />
    </span>
  );
}
