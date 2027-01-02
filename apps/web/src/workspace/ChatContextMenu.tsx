import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../ui/Icon.tsx';

export type MenuPosition = { x: number; y: number; anchor: HTMLElement };
export type MenuChat = {
  avatarUrl?: string | null;
  id: string;
  name: string;
  href: string;
  group: boolean;
  owner?: boolean;
  readOnly?: boolean;
};
export function ConversationItem({
  children,
  className,
  onMenu,
}: {
  children: ReactNode;
  className: string;
  onMenu: (position: MenuPosition) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | undefined>(undefined);
  const suppressUntil = useRef(0);
  const cancel = () => {
    clearTimeout(timer.current);
    origin.current = undefined;
  };
  useEffect(() => {
    document.addEventListener('scroll', cancel, true);
    return () => {
      cancel();
      document.removeEventListener('scroll', cancel, true);
    };
  }, []);
  const open = (element: HTMLDivElement, x: number, y: number) =>
    onMenu({ x, y, anchor: element.querySelector('a') ?? element });
  return (
    <div
      className={className}
      onContextMenu={(event) => {
        event.preventDefault();
        cancel();
        open(event.currentTarget, event.clientX, event.clientY);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          open(event.currentTarget, rect.left + 40, rect.top + 30);
        }
      }}
      onPointerDown={(event) => {
        cancel();
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        const element = event.currentTarget;
        const { clientX: x, clientY: y } = event;
        origin.current = { x, y };
        timer.current = setTimeout(() => {
          suppressUntil.current = Date.now() + 1000;
          open(element, x, y);
        }, 550);
      }}
      onPointerMove={(event) => {
        if (
          origin.current &&
          Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 10
        )
          cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onClickCapture={(event) => {
        if (Date.now() < suppressUntil.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressUntil.current = 0;
        }
      }}
    >
      {children}
    </div>
  );
}

export function ChatContextMenu({
  chat,
  position,
  pinned,
  favourite,
  onPin,
  onFavourite,
  onDelete,
  onLeave,
  onClose,
}: {
  chat: MenuChat;
  position: MenuPosition;
  pinned: boolean;
  favourite: boolean;
  onPin: () => void;
  onFavourite: () => void;
  onDelete: () => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        position.anchor.focus();
      } else if (event.key === 'Tab') onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', onClose, true);
    };
  }, [onClose, position.anchor]);
  const act = (callback: () => void) => {
    onClose();
    callback();
  };
  return createPortal(
    <div
      ref={menu}
      className="ws-chat-context"
      role="menu"
      aria-label={`Options for ${chat.name}`}
      style={{
        left: Math.max(8, Math.min(position.x, window.innerWidth - 248)),
        top: Math.max(8, Math.min(position.y, window.innerHeight - 300)),
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(event) => {
        const buttons = [
          ...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
        ];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? buttons.length - 1
                : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      <p>{chat.name}</p>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={pinned}
        onClick={() => act(onPin)}
      >
        <Icon name="pin" size={18} />
        {pinned ? 'Unpin chat' : 'Pin chat'}
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={favourite}
        onClick={() => act(onFavourite)}
      >
        <Icon name="star" size={18} />
        {favourite ? 'Remove from favourites' : 'Add to favourites'}
      </button>
      <button
        type="button"
        role="menuitem"
        className="ws-menu-danger"
        onClick={() => act(onDelete)}
      >
        Delete chat
      </button>
      {chat.group && (
        <button
          type="button"
          role="menuitem"
          className="ws-menu-danger"
          disabled={chat.readOnly}
          onClick={() => act(onLeave)}
        >
          Leave group
        </button>
      )}
    </div>,
    document.body,
  );
}
