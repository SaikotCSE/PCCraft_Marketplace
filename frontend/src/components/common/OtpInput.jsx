// OtpInput — a 6-digit code, shown as six boxes.
//
// It is one real input lying over drawn boxes, so pasting, autofill from the
// phone's messages, Backspace and screen readers all work as they do in any
// other field.
import { useState } from 'react';
import { cn } from '@utils/cn';

const LENGTH = 6;

const OtpInput = ({ value, onChange, disabled = false, error = false, inputRef, ...props }) => {
  const [isFocused, setIsFocused] = useState(false);
  const current = Math.min(value.length, LENGTH - 1);

  return (
    <div className="relative mx-auto w-fit">
      <div aria-hidden="true" className="flex justify-center gap-2 sm:gap-3">
        {Array.from({ length: LENGTH }, (_, index) => (
          <span
            key={index}
            className={cn(
              'grid h-12 w-10 place-items-center rounded-md border bg-white font-heading text-lg font-semibold text-text-primary shadow-sm transition sm:h-14 sm:w-12 sm:text-xl',
              error ? 'border-danger' : 'border-surface-300',
              isFocused && index === current && 'border-accent-500 ring-2 ring-accent-500/40',
              disabled && 'bg-surface-100 opacity-60',
            )}
          >
            {value[index]}
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="6-digit code"
        aria-invalid={error || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, LENGTH))}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        // The caret isn't drawn, so keep it where the next digit goes.
        onSelect={(e) => {
          const { value: text, selectionStart, selectionEnd } = e.currentTarget;
          if (selectionStart === selectionEnd && selectionEnd !== text.length) {
            e.currentTarget.setSelectionRange(text.length, text.length);
          }
        }}
        disabled={disabled}
        className="absolute inset-0 h-full w-full cursor-text opacity-0 disabled:cursor-not-allowed"
        {...props}
      />
    </div>
  );
};

export default OtpInput;
