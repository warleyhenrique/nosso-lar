import type { MouseEvent, ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { houseAnswered, onHouseAnswered } from './api';
import type { Me } from './api';
import { IconButton, PersonAvatar } from './components';
import { BrandMark, Icon } from './icons';
import type { IconName } from './icons';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  current: boolean;
  group?: string;
}

/** Barra lateral e conteúdo (docs/design/componentes.md, Barra lateral). Só os itens que já existem. */
export function Shell({
  me,
  items,
  onNavigate,
  onLogout,
  children,
}: {
  me: Me;
  items: NavItem[];
  onNavigate: (to: string) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const connected = useSyncExternalStore(onHouseAnswered, houseAnswered);

  function go(event: MouseEvent, to: string) {
    // Com Ctrl, Shift ou o botão do meio, o navegador abre em outra aba como sempre.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    onNavigate(to);
  }

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Principal">
        <div className="sidebar__brand">
          <BrandMark size={32} />
          Nosso Lar
        </div>
        <ul>
          {items.map((item, index) => (
            <li key={item.to}>
              {item.group && item.group !== items[index - 1]?.group && (
                <span className="sidebar__group">{item.group}</span>
              )}
              <a href={item.to} aria-current={item.current ? 'page' : undefined} onClick={(event) => go(event, item.to)}>
                <Icon name={item.icon} />
                {item.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="sidebar__foot">
          <PersonAvatar name={me.name} color={me.color} size={32} decorative />
          <div className="sidebar__who">
            <strong>{me.name}</strong>
            <span role="status" className={connected ? 'sidebar__state' : 'sidebar__state sidebar__state--off'}>
              {connected ? 'Conectado à casa' : 'Sem conexão com a casa'}
            </span>
          </div>
          <IconButton icon="logout" label="Sair" tooltip="top" onClick={onLogout} />
        </div>
      </nav>
      <main className="shell__main">
        <div className="shell__content">{children}</div>
      </main>
    </div>
  );
}

export function PageHeader({ overline, title, actions }: { overline?: string; title: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {overline && <p className="page-header__overline">{overline}</p>}
        <h1>{title}</h1>
      </div>
      {actions}
    </header>
  );
}
