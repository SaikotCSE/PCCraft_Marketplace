// AuthCard — the centred white card the password pages share.
import { Link } from 'react-router-dom';

import { ROUTES } from '@routes/routePaths';

const AuthCard = ({ title, subtitle, children }) => (
  <div className="flex min-h-[70vh] items-center justify-center bg-surface-200 px-4 py-12">
    <div className="w-full max-w-md rounded-md border border-surface-300 bg-white p-8 shadow-md">
      <div className="mb-6 text-center">
        <Link to={ROUTES.AUTH.LOGIN} className="text-sm text-text-secondary hover:text-accent-500">
          ← Back to sign in
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-text-primary">{title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>
      </div>
      {children}
    </div>
  </div>
);

export const SubmitButton = ({ busy, children }) => (
  <button
    type="submit"
    disabled={busy}
    className="w-full rounded-md bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
  >
    {children}
  </button>
);

export default AuthCard;
