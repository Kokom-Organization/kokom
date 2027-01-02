import { lazy, Suspense, useEffect, useRef } from 'react';
import { Icon } from '../../ui/Icon.tsx';
import { useAppearance } from '../../workspace/ThemeButton.tsx';
import './emoji-picker.css';

const Picker = lazy(() => import('emoji-picker-react'));

export function EmojiPicker({
  onSelect,
  onClose,
}: {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const appearance = useAppearance();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target as Element;
      if (!panel.current?.contains(target) && !target.closest('[aria-label="Choose emoji"]'))
        onClose();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  return (
    <div className="ws-emoji-picker" ref={panel} role="dialog" aria-label="Choose an emoji">
      <header>
        <strong>Emoji</strong>
        <button type="button" aria-label="Close emoji picker" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </header>
      <Suspense fallback={<p role="status">Loading emojis…</p>}>
        <Picker
          emojiStyle="google"
          lazyLoadEmojis
          colorScheme={appearance}
          width="100%"
          height={380}
          searchPlaceHolder="Search all emojis"
          onEmojiClick={(data) => onSelect(data.emoji)}
          previewConfig={{ showPreview: false }}
        />
      </Suspense>
    </div>
  );
}
