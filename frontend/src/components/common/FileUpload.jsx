// FileUpload — multi-image picker with preview grid.
//
// Spec §2.7 says the vendor product form uses this for image upload with:
//   • preview grid
//   • drag-to-reorder (simple HTML5 drag, no extra deps)
//   • star icon to mark a primary image
//   • max 8 images enforced per ProductService.MAX_PRODUCT_IMAGES
//
// Where neither the order nor a main image matters (reviews, returns), pass
// `ordered={false}`.
//
// Usage (controlled; `onChange` has to be the setter of a state):
//   const [images, setImages] = useState([]);   // [{file, alt_text, is_primary}]
//   <FileUpload value={images} onChange={setImages} max={8} />
//
// Each item is a draft "image": it may be a fresh upload (with `file`) or
// an existing server image (no `file`, but has `id` and a `url`). The
// vendor form distinguishes them via `item.id` presence.
import { useRef, useState } from 'react';
import { Star, Upload, X } from 'lucide-react';

import { MAX_PRODUCT_IMAGES } from '@/utils/constants';
import { shrinkImage } from '@/utils/shrinkImage';

const FileUpload = ({
  value = [],
  onChange,
  max = MAX_PRODUCT_IMAGES,
  accept = 'image/png,image/jpeg,image/webp,image/avif',
  disabled = false,
  ordered = true,
}) => {
  const inputRef = useRef(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(null);

  const remaining = Math.max(0, max - value.length);
  const canAdd = remaining > 0 && !disabled && !preparing;

  const addFiles = async (files) => {
    setError(null);
    if (!files.length) return;
    if (files.length > remaining) {
      setError(`At most ${max} image${max === 1 ? '' : 's'}; the rest were left out.`);
    }
    setPreparing(true);
    const incoming = await Promise.all(files.slice(0, remaining).map(shrinkImage));
    setPreparing(false);
    const drafts = incoming.map((file, i) => ({
      // local-only id so the grid stays stable across re-renders
      _localId: `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      preview: URL.createObjectURL(file),
      alt_text: file.name.replace(/\.[^.]+$/, ''),
      is_primary: false,
    }));
    // One of the others may have been removed in the meantime.
    onChange((current) => {
      if (current.length === 0) drafts[0].is_primary = true;
      return [...current, ...drafts];
    });
  };

  const handlePick = (e) => {
    addFiles([...e.target.files]);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDraggingOver(false);
    if (!canAdd) return;
    addFiles([...e.dataTransfer.files].filter(({ type }) => type.startsWith('image/')));
  };

  const removeAt = (idx) => {
    const next = value.filter((_, i) => i !== idx);
    // keep exactly one primary if any image remains
    if (next.length && !next.some((img) => img.is_primary)) {
      next[0] = { ...next[0], is_primary: true };
    }
    onChange(next);
  };

  const setPrimary = (idx) => {
    onChange(
      value.map((img, i) => ({ ...img, is_primary: i === idx })),
    );
  };

  const move = (from, to) => {
    if (from === to || to < 0 || to >= value.length) return;
    const next = [...value];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={max > 1}
        hidden
        onChange={handlePick}
        disabled={!canAdd}
      />
      <button
        type="button"
        disabled={!canAdd}
        onDragOver={(e) => {
          e.preventDefault();
          if (canAdd) setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={handleDrop}
        className={[
          'block w-full rounded-lg border-2 border-dashed p-6 text-center transition',
          canAdd ? 'cursor-pointer hover:border-accent-400' : 'cursor-not-allowed opacity-60',
          draggingOver ? 'border-accent-500 bg-accent-50' : 'border-surface-300 bg-surface-50',
        ].join(' ')}
        onClick={() => inputRef.current?.click()}
      >
        <Upload className="mx-auto h-6 w-6 text-text-secondary" aria-hidden="true" />
        <span className="mt-2 block text-sm text-text-secondary">
          {preparing && 'Preparing the photos…'}
          {!preparing && remaining === 0 && 'No more images can be added'}
          {!preparing &&
            remaining > 0 &&
            `Drag images here or click to browse (${remaining} slot${remaining === 1 ? '' : 's'} left)`}
        </span>
        <span className="mt-1 block text-xs text-text-secondary">JPG, PNG or WebP</span>
      </button>

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-700">{error}</p>
      )}

      {value.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {value.map((img, idx) => {
            const preview = img.preview || img.url || img.image;
            return (
              <li
                key={img.id || img._localId}
                draggable={ordered && !disabled}
                onDragStart={(e) => e.dataTransfer.setData('text/plain', String(idx))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = Number(e.dataTransfer.getData('text/plain'));
                  move(from, idx);
                }}
                className="group relative overflow-hidden rounded-lg border border-surface-200 bg-surface-50"
              >
                <img
                  src={preview}
                  alt={img.alt_text || 'Chosen image'}
                  className="aspect-square w-full object-cover"
                />
                {ordered && (
                  <>
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-primary-900/70 px-2 py-1 text-xs text-white opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => move(idx, idx - 1)}
                        disabled={idx === 0}
                        className="rounded px-1 hover:bg-white/20 disabled:opacity-30"
                        aria-label="Move earlier"
                      >
                        ◀
                      </button>
                      <span>#{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => move(idx, idx + 1)}
                        disabled={idx === value.length - 1}
                        className="rounded px-1 hover:bg-white/20 disabled:opacity-30"
                        aria-label="Move later"
                      >
                        ▶
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrimary(idx)}
                      className={[
                        'absolute right-1 top-1 rounded-full p-1 shadow',
                        img.is_primary
                          ? 'bg-accent-500 text-white'
                          : 'bg-white/90 text-text-secondary hover:text-accent-500',
                      ].join(' ')}
                      aria-label={img.is_primary ? 'Primary image' : 'Mark as primary'}
                      aria-pressed={img.is_primary}
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => removeAt(idx)}
                  className="absolute left-1 top-1 rounded-full bg-white/90 p-1 text-danger-700 shadow hover:bg-danger hover:text-white"
                  aria-label="Remove image"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {ordered && value.length > 0 && (
        <p className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
          Drag thumbnails to reorder. Star marks the primary.
        </p>
      )}
    </div>
  );
};

export default FileUpload;
