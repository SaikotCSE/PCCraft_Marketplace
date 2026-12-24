// Modal — a dialog above the page: in the middle, or as a sheet at the side.
//
//   size     sm, md, lg, xl, 2xl, or `sheet` for one of full height
//   onClose  for the ✕, the Esc key and a click beside the dialog; without
//            it they do nothing, e.g. while something is being saved
import { useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { useDialog } from '@hooks/useDialog';
import { cn } from '@utils/cn';

const CENTRED = 'max-h-[calc(100dvh-2rem)] animate-pop rounded-2xl';
const SIZES = {
  sm: `max-w-sm ${CENTRED}`,
  md: `max-w-md ${CENTRED}`,
  lg: `max-w-lg ${CENTRED}`,
  xl: `max-w-2xl ${CENTRED}`,
  '2xl': `max-w-5xl ${CENTRED}`,
  sheet: 'ml-auto h-full max-w-md animate-sheet',
};

const Modal = ({ open, ...props }) =>
  open ? createPortal(<Dialog {...props} />, document.body) : null;

const Dialog = ({ onClose, title, children, size = 'md', footer, contentClassName }) => {
  const ref = useDialog(onClose);
  const titleId = useId();

  return (
    <div
      className={cn(
        'fixed inset-0 z-[100] flex animate-fade items-center justify-center',
        size !== 'sheet' && 'p-4',
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={() => onClose?.()}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative flex w-full flex-col overflow-hidden bg-surface shadow-2xl outline-none',
          SIZES[size],
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
          <h2 id={titleId} className="font-heading text-base font-semibold text-text-primary">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Close dialog"
            className="-mr-2 rounded-md p-2 text-text-secondary hover:bg-surface-100 hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', contentClassName)}>
          {children}
        </div>
        {footer && (
          <footer className="flex shrink-0 justify-end gap-2 border-t border-border bg-surface-50 px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
};

export default Modal;
