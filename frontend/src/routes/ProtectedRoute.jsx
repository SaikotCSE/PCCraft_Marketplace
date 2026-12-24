// ProtectedRoute — auth + role gate.
//
// Usage in the route tree:
//   { element: <ProtectedRoute roles={['customer']} />, children: [...] }
//
// Behavior:
//   - Not logged in → /login with a `next` query param, so the login page
//     can come back here.
//   - Wrong role → a notice, and the home page of the role they have.
//   - `approvedVendor` and the store isn't approved yet → /vendor/pending,
//     which shows the state of the application.
//   - Otherwise render <Outlet />.
//
// The API enforces all of this too; these gates only keep people from
// landing on pages that can't load anything for them.
import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';

import { useAuthStore } from '@context/useAuthStore';
import { homeForRole, ROUTE_PATHS } from '@routes/routePaths';
import { VENDOR_APPROVAL_STATUSES } from '@utils/constants';

const ProtectedRoute = ({ roles, approvedVendor = false }) => {
  const location = useLocation();
  const { isAuthenticated, role, user } = useAuthStore();

  if (!isAuthenticated) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`${ROUTE_PATHS.LOGIN}?next=${next}`} replace />;
  }

  if (roles?.length && !roles.includes(role)) {
    return <WrongRole role={role} pathname={location.pathname} />;
  }

  if (approvedVendor && user?.vendor_status !== VENDOR_APPROVAL_STATUSES.APPROVED) {
    return <Navigate to={ROUTE_PATHS.VENDOR_PENDING} replace />;
  }

  return <Outlet />;
};

// A redirect without a word reads as "I clicked and nothing happened".
function WrongRole({ role, pathname }) {
  useEffect(() => {
    toast(`That page isn't available for ${role} accounts.`, {
      icon: '🔒',
      id: `gate-${pathname}`,
    });
  }, [role, pathname]);

  return <Navigate to={homeForRole(role)} replace />;
}

export default ProtectedRoute;
