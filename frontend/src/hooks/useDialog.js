// useDialog — what a dialog owes people who use the keyboard.
//
// While it is open, the focus is inside, the page behind it can't be used or
// scrolled, and Esc closes it. Afterwards the focus returns to where it was.
import { useEffect, useRef, useState } from 'react';

/** The dialogs on screen; only the last one can be used. */
const dialogs = [];

const update = () => {
  const top = dialogs.at(-1);
  for (const child of document.body.children) {
    // Messages stay above dialogs.
    if (child.hasAttribute('data-rht-toaster')) continue;
    child.inert = Boolean(top) && !child.contains(top);
  }

  const page = document.documentElement;
  if (!top) {
    page.style.overflow = '';
    page.style.scrollbarGutter = '';
  } else if (!page.style.overflow) {
    // Keep the room of the scrollbar, or everything jumps to the side.
    page.style.scrollbarGutter = window.innerWidth > page.clientWidth ? 'stable' : '';
    page.style.overflow = 'hidden';
  }
};

/**
 * The dialog has to be in a portal: everything beside it becomes inert.
 *
 * @param {() => void} [onClose]  leave it out while the dialog must stay open
 * @param {boolean} [isOpen]      for a dialog that stays mounted when closed
 * @returns a ref for the dialog, which needs `tabIndex={-1}`
 */
export function useDialog(onClose, isOpen = true) {
  const ref = useRef(null);
  // An `autoFocus` inside has taken the focus before the effect below runs.
  const [atFirst] = useState(() => document.activeElement);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return undefined;
    const dialog = ref.current;
    const isInside = dialog.contains(document.activeElement);
    const before = isInside ? atFirst : document.activeElement;
    dialogs.push(dialog);
    update();
    if (!isInside) dialog.focus({ preventScroll: true });

    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && dialogs.at(-1) === dialog) {
        close.current?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      dialogs.splice(dialogs.indexOf(dialog), 1);
      update();
      before?.focus?.({ preventScroll: true });
    };
  }, [isOpen, atFirst]);

  return ref;
}

export default useDialog;
