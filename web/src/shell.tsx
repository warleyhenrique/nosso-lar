import type { MouseEvent, ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { houseAnswered, onHouseAnswered } from './api';
import type { Me } from './api';
import { Badge, IconButton, PersonAvatar } from './components';
import { BrandMark, Icon } from './icons';
import type { IconName } from './icons';
import { cx, FOCUS } from './ui/cx';

export interface NavItem {
  /** Sem `to`, o item ainda não tem tela: aparece apagado, com "em breve", sem link e sem foco. */
  to?: string;
  label: string;
  icon: IconName;
  current?: boolean;
}

const ITEM = 'flex min-h-11 items-center gap-3 rounded-md px-3 text-label-lg';

/** Barra lateral de 256 px e conteúdo ao lado (docs/design/componentes.md, Navegação). */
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
    <div className="flex min-h-screen bg-background text-on-surface">
      <nav
        className="sticky top-0 flex h-screen w-64 shrink-0 flex-col gap-6 border-r border-outline-variant/60 bg-surface-container-low p-6"
        aria-label="Principal"
      >
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="font-display text-title-md text-on-surface">Nosso Lar</span>
        </div>
        <ul className="m-0 flex flex-1 list-none flex-col gap-1 overflow-y-auto p-0">
          {items.map((item) => (
            <li key={item.label}>
              {item.to ? (
                <a
                  href={item.to}
                  aria-current={item.current ? 'page' : undefined}
                  onClick={(event) => go(event, item.to!)}
                  className={cx(
                    ITEM,
                    FOCUS,
                    item.current
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
                  )}
                >
                  <Icon name={item.icon} filled={item.current} />
                  {item.label}
                </a>
              ) : (
                <span aria-disabled="true" className={cx(ITEM, 'cursor-not-allowed text-on-surface-variant opacity-70')}>
                  <Icon name={item.icon} />
                  <span className="flex-1">{item.label}</span>
                  <Badge>em breve</Badge>
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-3 border-t border-outline-variant/60 pt-4">
          <PersonAvatar name={me.name} color={me.color} size={32} decorative />
          <div className="flex min-w-0 flex-1 flex-col">
            <strong className="truncate text-label-lg text-on-surface">{me.name}</strong>
            <span
              role="status"
              className={cx(
                'flex items-center gap-1.5 text-body-sm',
                connected ? 'text-on-surface-variant' : 'text-error',
              )}
            >
              <span className={cx('size-2 shrink-0 rounded-full', connected ? 'bg-success' : 'bg-error')} aria-hidden="true" />
              {connected ? 'Conectado à casa' : 'Sem conexão com a casa'}
            </span>
          </div>
          <IconButton icon="logout" label="Sair" tooltip="top" onClick={onLogout} />
        </div>
      </nav>
      <main className="min-w-0 flex-1 px-10 py-8">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6">{children}</div>
      </main>
    </div>
  );
}
