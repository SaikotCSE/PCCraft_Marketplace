// DocumentUpload — one PDF or image, picked or dropped. The form that uses it
// keeps the file and says what is wrong with it (see `documentSchema`).
import { useId, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';

import { cn } from '@utils/cn';

const formatBytes = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/**
 * @param {{ label: string, file: File | null | undefined, required?: boolean,
 *   onChange: (file: File | null) => void, error?: string }} props
 */
export default function DocumentUpload({ label, file, onChange, error, required }) {
  const id = useId();
  const [dragOver, setDragOver] = useState(false);

  const drop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files[0]) onChange(e.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-1.5">
      <span id={`${id}-label`} className="block text-sm font-medium text-text-primary">
        {label}
        {required && <span className="text-danger-700"> *</span>}
      </span>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={drop}
        className={cn(
          'relative rounded-md border-2 border-dashed transition-colors focus-within:ring-2 focus-within:ring-accent-500',
          dragOver && 'border-accent-500 bg-accent-500/5',
          !dragOver && 'bg-surface-50',
          !dragOver && (error ? 'border-danger' : 'border-surface-300 hover:border-accent-500/60'),
        )}
      >
        <label className="flex cursor-pointer items-center gap-3 p-4 pr-12">
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            aria-labelledby={`${id}-label`}
            aria-describedby={error ? `${id}-error` : undefined}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files[0]) onChange(e.target.files[0]);
              e.target.value = '';
            }}
          />
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-accent-500/10 text-accent-500">
            {file ? (
              <FileText className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Upload className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-text-primary">
              {file ? file.name : 'Drop a file here or browse'}
            </span>
            <span className="block text-xs text-text-secondary">
              {file ? formatBytes(file.size) : 'PDF, JPG, PNG or WebP, up to 5 MB'}
            </span>
          </span>
        </label>
        {file && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`Remove ${file.name}`}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-text-secondary hover:bg-surface-200 hover:text-danger-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger-700">
          {error}
        </p>
      )}
    </div>
  );
}
