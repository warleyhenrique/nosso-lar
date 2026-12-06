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
} as const;

export type IconName = keyof typeof SYMBOLS;
export type IconSize = 14 | 16 | 18 | 20 | 22 | 24 | 32 | 48;

/** Sempre decorativo: o nome fica no texto ao lado ou no `aria-label` do botão. */
export function Icon({ name, size = 20, filled = false }: { name: IconName; size?: IconSize; filled?: boolean }) {
  return (
    <span
      className={`lar-icon material-symbols-outlined icon-${size}${filled ? ' icon-fill' : ''}`}
      data-icon={SYMBOLS[name]}
      aria-hidden="true"
    />
  );
}

/** O símbolo da casa com a luz acesa. A cor das paredes vem do texto em volta. */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <path d="M8 23.5L24 10l16 13.5" stroke="currentColor" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M13 21v14.5a3.5 3.5 0 0 0 3.5 3.5h15a3.5 3.5 0 0 0 3.5-3.5V21"
        stroke="currentColor"
        strokeWidth={4.2}
        strokeLinecap="round"
      />
      <circle className="lar-brand-light" cx="24" cy="29" r="5" />
    </svg>
  );
}
