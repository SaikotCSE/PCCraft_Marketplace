// LoginPage — two-phase login: role selection (phase 1) → credentials (phase 2).
//
// On phase 1 the user picks "Customer", "Vendor", or "Admin". Phase 2
// shows an email + password form. On success the user is redirected to
// a role-appropriate landing page (customer → /, vendor → /vendor/dashboard,
// admin → /admin/dashboard) via the `redirectByRole` helper below.
//
// Backend contract (LoginView): wrong credentials are a 401 with the code
// "unauthenticated". Every other refusal (role_mismatch, account_disabled,
// account_locked, email_not_verified) carries a message made for the user.
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import { ArrowLeft, LogIn, Mail, Shield, Store, User } from 'lucide-react';

import useAuthStore from '@context/useAuthStore';
import { loginSchema } from '@utils/validators';
import { homeForRole, ROUTES, safeNextPath } from '@routes/routePaths';
import FormField, { PasswordField } from '@components/common/FormField';
import RoleCard from '@components/common/RoleCard';
import { cn } from '@utils/cn';

const ROLE_OPTIONS = [
  {
    value: 'customer',
    title: 'Customer',
    description: 'Shop PC parts, build wishlists, and track orders.',
    icon: User,
    tone: 'accent',
  },
  {
    value: 'vendor',
    title: 'Vendor',
    description: 'Manage your storefront, products, and fulfillment.',
    icon: Store,
    tone: 'info',
  },
  {
    value: 'admin',
    title: 'Admin',
    description: 'Approve vendors, moderate catalog, and review reports.',
    icon: Shield,
    tone: 'warning',
  },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useAuthStore((s) => s.login);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.role);

  // If the user was redirected here from the registration page, show
  // the backend's "please sign in" message so they know what to do next.
  const registrationMessage = location.state?.registrationMessage;

  const [phase, setPhase] = useState('select');
  const [selectedRole, setSelectedRole] = useState(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
    setError,
    reset,
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', role: 'customer' },
  });

  // Keep RHF's hidden `role` field in sync with the role-card the user
  // picked on phase 1. The schema validates `role`, the API requires
  // it, and the user never types it — so we own it here.
  useEffect(() => {
    if (selectedRole) setValue('role', selectedRole, { shouldValidate: false });
  }, [selectedRole, setValue]);

  const handleRoleSelect = (value) => {
    setSelectedRole(value);
    setPhase('credentials');
    reset();
  };

  const handleBack = () => {
    setPhase('select');
    setSelectedRole(null);
    reset();
  };

  const onSubmit = async (values) => {
    try {
      // RHF holds `role` (synced from `selectedRole` above), so we pass
      // the form values through as-is.
      const user = await login({ ...values, role: values.role || selectedRole });
      // Signing in re-renders this page, which then redirects (see below).
      toast.success(`Welcome back, ${user?.full_name || 'friend'}!`);
    } catch (err) {
      const apiError = err.response?.data?.error;
      if (apiError?.code === 'unauthenticated') {
        setError('password', { type: 'server', message: 'Email or password is incorrect.' });
      } else if (apiError?.code === 'email_not_verified') {
        // The code screen of the sign-up page can send a new code.
        toast.error(apiError.message);
        navigate(ROUTES.AUTH.REGISTER_CUSTOMER, {
          state: { verifyEmail: values.email, from: safeNextPath(location.search) },
        });
      } else {
        setError('root', {
          message: apiError?.message || 'Could not reach the server. Please try again.',
        });
      }
    }
  };

  // Signed in, now or already: on to the page they came for.
  if (isAuthenticated && role) {
    return <Navigate to={safeNextPath(location.search) || homeForRole(role)} replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-200 px-4 py-12">
      <div className="w-full max-w-2xl animate-pccraft-fade-up rounded-md border border-surface-300 bg-white p-8 shadow-md">
        <div className="mb-6 text-center">
          <Link to={ROUTES.HOME} className="text-sm text-text-secondary hover:text-accent-500">
            ← Back to home
          </Link>
          <h1 className="mt-2 text-2xl font-semibold text-text-primary">Sign in to PCCraft</h1>
          <p className="mt-1 text-sm text-text-secondary">
            {phase === 'select'
              ? 'Choose how you want to sign in.'
              : 'Enter your email and password to continue.'}
          </p>
        </div>

        {registrationMessage && phase === 'select' ? (
          <div
            role="status"
            className="mb-4 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success-700"
          >
            {registrationMessage}
          </div>
        ) : null}

        {phase === 'select' ? (
          <div key="select" className="grid animate-pccraft-fade-up gap-4 sm:grid-cols-3">
            {ROLE_OPTIONS.map((opt) => (
              <RoleCard
                key={opt.value}
                icon={opt.icon}
                title={opt.title}
                description={opt.description}
                tone={opt.tone}
                onSelect={() => handleRoleSelect(opt.value)}
              />
            ))}
          </div>
        ) : (
          <form
            key="credentials"
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            className="animate-pccraft-fade-up space-y-4"
          >
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-accent-500"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Change role
            </button>

            <div className="rounded-md border border-surface-200 bg-surface-50 px-3 py-2 text-xs uppercase tracking-wide text-text-secondary">
              Signing in as <span className="font-semibold text-text-primary">{selectedRole}</span>
            </div>

            <FormField
              label="Email address"
              type="email"
              error={errors.email?.message}
              required
              registration={register('email')}
              autoComplete="email"
              placeholder="you@example.com"
              leadingIcon={<Mail className="h-4 w-4" />}
            />

            {/*
              Hidden `role` so the zodResolver sees a complete payload
              (loginSchema requires role). The user picks the role on
              phase 1; we mirror it into the form via setValue above.
            */}
            <input type="hidden" {...register('role')} value={selectedRole || ''} />

            <PasswordField
              label="Password"
              error={errors.password?.message}
              required
              autoComplete="current-password"
              registration={register('password')}
            />

            <div className="text-right text-sm">
              <Link
                to={ROUTES.AUTH.FORGOT_PASSWORD}
                className="text-accent-500 hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            {errors.root?.message && (
              <div
                role="alert"
                className={cn(
                  'rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-700'
                )}
              >
                {errors.root.message}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>

            <p className="text-center text-sm text-text-secondary">
              {selectedRole === 'vendor' ? 'Not selling with us yet?' : "Don't have an account?"}{' '}
              <Link
                to={selectedRole === 'vendor' ? ROUTES.AUTH.REGISTER_VENDOR : ROUTES.AUTH.REGISTER_CUSTOMER}
                className="text-accent-500 hover:underline"
              >
                {selectedRole === 'vendor' ? 'Apply to sell' : 'Create one'}
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
