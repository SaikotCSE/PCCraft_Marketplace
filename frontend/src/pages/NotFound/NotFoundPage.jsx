// NotFoundPage — for unknown addresses and things that no longer exist.
import { Link } from 'react-router-dom';

import PageMeta from '@components/common/PageMeta';
import { paths } from '@routes/routePaths';

const NotFoundPage = () => (
  <section className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
    <PageMeta title="Not found" hidden />
    <p className="font-heading text-6xl font-bold text-accent-500">404</p>
    <h1 className="mt-4 font-heading text-2xl font-bold text-text-primary">Page not found</h1>
    <p className="mt-2 text-sm text-text-secondary">
      The address may be mistyped, or the product or page is no longer here.
    </p>
    <div className="mt-8 flex flex-wrap justify-center gap-3">
      <Link
        to={paths.home()}
        className="rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-600"
      >
        Go to the home page
      </Link>
      <Link
        to={paths.products()}
        className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-semibold text-text-primary hover:bg-surface-100"
      >
        Browse products
      </Link>
    </div>
  </section>
);

export default NotFoundPage;
