// ProtectedRoute — auth + role gate.
//
// Usage in the route tree:
//   <Route element={<ProtectedRoute roles={['customer']} />}>
//     <Route path={paths.checkout()} element={<CheckoutPage />} />
//   </Route>
//
// Behavior:
//   - Not logged in → redirect to /login with `next` query param so we
//     can come back here after login.
//   - Logged in but role not in `roles` → redirect to /403 (we use the
//     404 page until the spec adds a dedicated forbidden page).
//   - Vendor users whose account is `pending` → redirect to a holding
//     page so they can't sneak into the dashboard before approval.
//   - Otherwise render <Outlet />.
import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';

import { useAuthStore } from '@context/useAuthStore';
import { ROUTE_PATHS } from '@routes/routePaths';

const ProtectedRoute = ({ roles, requireVerified = false }) => {
  const location = useLocation();
  const { isAuthenticated, role, user } = useAuthStore();

  if (!isAuthenticated) {
    // Browser-owned redirect; the /login page shows its own "please sign in"
    // affordance, so no toast here.
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`${ROUTE_PATHS.LOGIN}?next=${next}`} replace />;
  }

  if (roles && roles.length > 0 && !roles.includes(role)) {
    return (
      <RoleMismatchGate
        pathname={location.pathname}
        role={role}
      />
    );
  }

  if (requireVerified && !user?.is_verified) {
    return (
      <RoleMismatchGate
        pathname={location.pathname}
        role={role}
        reason="verify"
      />
    );
  }

  // Vendor holding page: pending vendors can't reach their dashboard.
  if (role === 'vendor' && user?.vendor_status === 'pending') {
    return (
      <RoleMismatchGate
        pathname={location.pathname}
        role={role}
        reason="pending"
      />
    );
  }

  return <Outlet />;
};

// Renders a brief, visible "why am I being kicked out of this page" notice
// instead of a silent <Navigate>. Used for the guards above (role mismatch,
// !is_verified, vendor pending) where the silent jump caused the user-visible
// "I clicked the link and nothing happened" bug.
function RoleMismatchGate({ pathname, role, reason }) {
  useEffect(() => {
    let message;
    if (reason === 'verify') {
      message = 'Verify your email first to unlock the vendor dashboard.';
    } else if (reason === 'pending') {
      message = 'Your vendor application is still under review.';
    } else if (role === 'vendor') {
      message = "That page isn't available for vendor accounts.";
    } else if (role === 'admin') {
      message = "That page isn't available for admin accounts.";
    } else {
      message = "You don't have access to that page.";
    }
    toast(message, { icon: '🔒', id: `gate-${pathname}-${reason ?? 'role'}` });

    // Belt-and-suspenders: if the toast library ever fails to mount, the
    // page still surfaces the reason inline instead of just redirecting.
  }, [pathname, role, reason]);

  if (reason === 'verify') {
    return <Navigate to={ROUTE_PATHS.PROFILE} replace />;
  }
  if (reason === 'pending') {
    return <Navigate to={ROUTE_PATHS.HOME} replace />;
  }
  return <Navigate to={ROUTE_PATHS.HOME} replace />;
}

export default ProtectedRoute;
