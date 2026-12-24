import { useEffect } from 'react';

interface ShortcutHandlers {
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleCountIn: () => void;
  onToggleMetronome: () => void;
  onToggleLoop: () => void;
  onSeekRelative: (deltaMs: number) => void;
  onAdjustSpeed: (delta: number) => void;
  disabled?: boolean;
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (handlers.disabled) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.code) {
        case 'Space':
          event.preventDefault();
          handlers.onTogglePlay();
          break;
        case 'Escape':
          event.preventDefault();
          handlers.onStop();
          break;
        case 'KeyC':
          event.preventDefault();
          handlers.onToggleCountIn();
          break;
        case 'KeyM':
          event.preventDefault();
          handlers.onToggleMetronome();
          break;
        case 'KeyL':
          event.preventDefault();
          handlers.onToggleLoop();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          handlers.onSeekRelative(event.shiftKey ? -10000 : -5000);
          break;
        case 'ArrowRight':
          event.preventDefault();
          handlers.onSeekRelative(event.shiftKey ? 10000 : 5000);
          break;
        case 'Equal':
        case 'NumpadAdd':
          event.preventDefault();
          handlers.onAdjustSpeed(0.05);
          break;
        case 'Minus':
        case 'NumpadSubtract':
          event.preventDefault();
          handlers.onAdjustSpeed(-0.05);
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
