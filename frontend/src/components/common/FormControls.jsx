// FormControls — labelled inputs of the admin's and the vendor's forms.
import { useId, useRef } from 'react';
import { ImagePlus, UploadCloud, X } from 'lucide-react';
import toast from 'react-hot-toast';

import { cn } from '@utils/cn';
import { mediaUrl } from '@utils/mediaUrl';
import { shrinkImage } from '@utils/shrinkImage';

export const INPUT =
  'w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-accent-400 focus:outline-none focus:ring-1 focus:ring-accent-400';

const LABEL = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-text-secondary';

/** A label around one input. */
export const Field = ({ label, hint, required, children }) => (
  <label className="block">
    <span className={LABEL}>
      {label} {required && <span className="text-danger-700">*</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-xs text-text-secondary">{hint}</span>}
  </label>
);

export const Toggle = ({ label, checked, onChange, on, off }) => {
  const id = useId();
  return (
    <div>
      <span id={id} className={LABEL}>
        {label}
      </span>
      <span className="flex items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={id}
          onClick={() => onChange(!checked)}
          className={cn(
            'inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
            checked ? 'bg-accent-500' : 'bg-surface-300',
          )}
        >
          <span
            className={cn(
              'inline-block h-5 w-5 rounded-full bg-white shadow transition-transform',
              checked ? 'translate-x-6' : 'translate-x-1',
            )}
          />
        </button>
        <span className="text-xs text-text-secondary">{checked ? on : off}</span>
      </span>
    </div>
  );
};

/** What an `ImagePicker` holds: the picture shown, and the file if it is a new one. */
export const imageValue = (url) => ({ url: url || null, file: null });

/** Adds a picked, kept or removed image to a multipart request. */
export const appendImage = (body, name, image) => {
  if (image.file) body.append(name, image.file);
  else if (!image.url) body.append(name, ''); // none, or removed
};

export const ImagePicker = ({ label, hint, value, onChange, maxMb, wide = false }) => {
  const inputRef = useRef(null);

  const pick = async (e) => {
    const [picked] = e.target.files;
    e.target.value = '';
    if (!picked) return;
    const file = await shrinkImage(picked);
    if (file.size > maxMb * 1024 * 1024) {
      toast.error(`${label}: choose an image of at most ${maxMb} MB.`);
      return;
    }
    onChange({ url: URL.createObjectURL(file), file });
  };

  return (
    <div role="group" aria-label={label}>
      <span className={LABEL}>{label}</span>
      <div className="flex items-start gap-3">
        <div
          className={cn(
            'flex h-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-surface-300 bg-surface-50',
            wide ? 'w-36' : 'w-20',
          )}
        >
          {value.url ? (
            <img
              src={mediaUrl(value.url)}
              alt={`${label} preview`}
              className={cn('h-full w-full', wide ? 'object-cover' : 'object-contain')}
            />
          ) : (
            <ImagePlus className="h-6 w-6 text-text-secondary" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={() => inputRef.current.click()}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:bg-surface-50"
          >
            <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
            {value.url ? 'Replace' : 'Upload'}
          </button>
          {value.url && (
            <button
              type="button"
              onClick={() => onChange(imageValue(null))}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Remove
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label={label}
            hidden
            onChange={pick}
          />
        </div>
      </div>
      <p className="mt-1 text-xs text-text-secondary">
        {hint} PNG, JPG or WebP, up to {maxMb} MB.
      </p>
    </div>
  );
};
