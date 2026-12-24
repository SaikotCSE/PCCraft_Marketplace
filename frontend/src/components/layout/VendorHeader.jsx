// VendorHeader — top bar for the /vendor/* workspace.
//
// Rendered once by VendorShell above the <Outlet /> so every vendor page
// inherits a consistent header. The store identity is shown in the
// sidebar, and a global "Hi, Vendor" greeting is redundant with the
// avatar + name already rendered in the sidebar footer — so the top
// bar only carries a single workspace shortcut: a link to the
// vendor's public storefront. Logout is intentionally NOT here; it
// lives in the sidebar footer (see SidebarFooter in VendorShell.jsx).
//
// State sources:
//   - `useAuthStore` for the signed-in user (Zustand; no localStorage).
//   - Route paths from `routes/routePaths.js` (never hardcoded).
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import { paths } from '@/routes/routePaths';
import { VENDOR_APPROVAL_STATUSES } from '@utils/constants';

export default function VendorHeader() {
  const user = useAuthStore((s) => s.user);
  // Unapproved stores have no public page yet.
  const approved = user?.vendor_status === VENDOR_APPROVAL_STATUSES.APPROVED;
  const storeSlug = user?.store_slug || null;

  return (
    <header className="sticky top-0 z-20 border-b border-surface-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      <div className="flex items-center justify-end gap-3 px-4 py-3 sm:px-6">
        {storeSlug && approved ? (
          <Link
            to={paths.vendorPublic(storeSlug)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-surface-200 bg-white px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-50"
          >
            View storefront
            <ExternalLink className="h-3 w-3" />
          </Link>
        ) : null}
      </div>
    </header>
  );
}
