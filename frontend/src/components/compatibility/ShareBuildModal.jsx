// ShareBuildModal — shows the public share URL with copy-to-clipboard.
//
// The page decides what is shared: the builder saves the build it shows,
// My builds publishes the one that was clicked.

import { useEffect, useRef, useState } from 'react';
import { Clipboard, ClipboardCheck, Loader2, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';

import Modal from '@components/common/Modal';
import { paths } from '@routes/routePaths';
import { cn } from '@utils/cn';
import { copyText } from '@utils/copyText';

/**
 * @param {object} props
 * @param {() => Promise<{share_token: string}>} props.share
 *   Makes the build public and resolves to it. Runs when the modal opens.
 */
const ShareBuildModal = ({ open, onClose, share }) => {
  const [url, setUrl] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(null);
  const shareRef = useRef(share);
  shareRef.current = share;

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setUrl(null);
    setCopied(false);
    setError(null);
    shareRef.current().then(
      (build) => {
        if (!cancelled) setUrl(window.location.origin + paths.sharedBuild(build.share_token));
      },
      (err) => {
        if (!cancelled) {
          setError(err.response?.data?.error?.message || 'Could not create a share link.');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleCopy = async () => {
    if (!url) return;
    try {
      await copyText(url);
      setCopied(true);
      toast.success('Share link copied.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Copy failed — please copy manually.');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Share your build" size="md">
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-text-secondary">
          <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Anyone with this link can look at the build and copy it, but not
            change it. You can stop sharing under My builds.
          </span>
        </div>

        {error ? (
          <div className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger-700">
            {error}
          </div>
        ) : !url ? (
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface-50 px-3 py-3 text-sm text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Generating share link…
          </div>
        ) : (
          <div className="space-y-2">
            <label
              htmlFor="share-url"
              className="text-xs font-semibold uppercase tracking-wide text-text-secondary"
            >
              Public URL
            </label>
            <div className="flex items-stretch gap-2">
              <input
                id="share-url"
                type="text"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
                className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <button
                type="button"
                onClick={handleCopy}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold transition',
                  copied
                    ? 'bg-emerald-500 text-white'
                    : 'bg-accent-500 text-white hover:bg-accent-600',
                )}
              >
                {copied ? (
                  <>
                    <ClipboardCheck className="h-4 w-4" /> Copied
                  </>
                ) : (
                  <>
                    <Clipboard className="h-4 w-4" /> Copy
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-text-secondary">
              The link always shows the build as you last saved it.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default ShareBuildModal;