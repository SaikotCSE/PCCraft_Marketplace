// AdminCategoriesListPage — the categories, as a searchable table or a tree.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FolderTree, Pencil, Plus, RotateCcw, Trash2, XCircle } from 'lucide-react';

import ArchiveDialogs from '@components/admin/ArchiveDialogs';
import EmptyState from '@components/common/EmptyState';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import StatusBadge from '@components/common/StatusBadge';
import { FilterTabs, SearchField } from '@components/common/TableFilters';
import Pagination from '@components/products/Pagination';
import { useArchiveActions } from '@hooks/useArchiveActions';
import { usePageTitle } from '@hooks/usePageTitle';
import { useTableFilters } from '@hooks/useTableFilters';
import { paths } from '@routes/routePaths';
import { adminService } from '@services/adminService';

const PAGE_SIZE = 25;
const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Archived' },
];
const VIEWS = [
  { value: 'list', label: 'List' },
  { value: 'tree', label: 'Tree' },
];
const BUTTON =
  'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-60';

const AdminCategoriesListPage = () => {
  usePageTitle('Categories · Admin · PCCraft');
  const [view, setView] = useState('list');
  const { filters, set, params, setPage, clear, isFiltered } = useTableFilters();
  const [confirm, setConfirm] = useState(null);
  const actions = useArchiveActions('category');

  const query = {
    search: params.search,
    is_active: params.status,
    page: params.page,
    page_size: PAGE_SIZE,
  };
  const list = useQuery({
    queryKey: ['admin', 'categories', query],
    queryFn: () => adminService.listCategories(query),
    enabled: view === 'list',
    placeholderData: keepPreviousData,
  });
  const tree = useQuery({
    queryKey: ['admin', 'categories', 'tree'],
    queryFn: adminService.categoryTree,
    enabled: view === 'tree',
  });
  const shown = view === 'list' ? list : tree;
  const rows = (view === 'list' ? list.data?.results : tree.data) ?? [];

  const buttons = (category) => (
    <CategoryButtons
      category={category}
      onArchive={() => setConfirm({ action: 'archive', item: category })}
      onErase={() => setConfirm({ action: 'erase', item: category })}
      onRestore={() => actions.restore.mutate(category.slug)}
      restoring={actions.restore.isPending}
    />
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-text-primary">Categories</h1>
          <p className="mt-1 text-sm text-text-secondary">
            How the shop is divided, two levels deep at most
          </p>
        </div>
        <Link
          to={paths.adminCategoryNew()}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New category
        </Link>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {view === 'list' && (
          <>
            <SearchField
              value={filters.search}
              onChange={(search) => set({ search })}
              placeholder="Search by name or slug…"
            />
            <FilterTabs
              label="Status"
              tabs={STATUS_TABS}
              value={filters.status}
              onChange={(status) => set({ status })}
            />
          </>
        )}
        <FilterTabs label="View" tabs={VIEWS} value={view} onChange={setView} />
      </div>

      {shown.isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : shown.isError ? (
        <ErrorState title="Could not load the categories" onRetry={shown.refetch} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title={isFiltered ? 'No categories match your filters' : 'No categories yet'}
          description={isFiltered ? undefined : 'Products need one, so create your first category.'}
          actionLabel={isFiltered ? 'Clear filters' : undefined}
          onAction={clear}
        />
      ) : view === 'tree' ? (
        <ul className="rounded-xl border border-surface-200 bg-surface p-3">
          {rows.map((root) => (
            <TreeNode key={root.id} node={root} buttons={buttons} />
          ))}
        </ul>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-surface-200 bg-surface shadow-sm">
            <table className="min-w-full divide-y divide-surface-200 text-sm">
              <thead className="bg-surface-50 text-left text-text-secondary">
                <tr>
                  {['Name', 'Slug', 'Parent', 'Products', 'Status'].map((title) => (
                    <th key={title} className="px-4 py-2 font-semibold">
                      {title}
                    </th>
                  ))}
                  <th className="px-4 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100">
                {rows.map((category) => (
                  <tr key={category.id} className="hover:bg-surface-50">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        to={paths.adminCategoryEdit(category.slug)}
                        className="text-text-primary hover:text-accent-600"
                      >
                        {category.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{category.slug}</td>
                    <td className="px-4 py-3 text-text-secondary">{category.parent ?? '—'}</td>
                    <td className="px-4 py-3 text-text-secondary">{category.product_count}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={category.is_active ? 'ACTIVE' : 'ARCHIVED'} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">{buttons(category)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.data.pagination.total_pages > 1 && (
            <Pagination pagination={list.data.pagination} onPageChange={setPage} />
          )}
        </>
      )}

      <ArchiveDialogs
        kind="category"
        actions={actions}
        target={confirm}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
};

const CategoryButtons = ({ category, onArchive, onErase, onRestore, restoring }) => (
  <>
    <Link
      to={paths.adminCategoryEdit(category.slug)}
      className={`${BUTTON} border-border bg-surface hover:bg-surface-50`}
    >
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
    </Link>
    {category.is_active ? (
      <button
        type="button"
        onClick={onArchive}
        className={`${BUTTON} border-red-200 bg-red-50 text-red-700 hover:bg-red-100`}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Archive
      </button>
    ) : (
      <>
        <button
          type="button"
          onClick={onRestore}
          disabled={restoring}
          className={`${BUTTON} border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore
        </button>
        <button
          type="button"
          onClick={onErase}
          className={`${BUTTON} border-red-200 bg-red-50 text-red-700 hover:bg-red-100`}
        >
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Delete
        </button>
      </>
    )}
  </>
);

const TreeNode = ({ node, buttons }) => (
  <li>
    <div className="flex flex-wrap items-center gap-2 rounded-md py-1.5 pl-1 pr-2 text-sm hover:bg-surface-50">
      <FolderTree className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <Link
        to={paths.adminCategoryEdit(node.slug)}
        className="font-medium text-text-primary hover:text-accent-600"
      >
        {node.name}
      </Link>
      <span className="text-xs text-text-secondary">/{node.slug}</span>
      {!node.is_active && <StatusBadge status="ARCHIVED" size="sm" />}
      <span className="ml-auto flex gap-1">{buttons(node)}</span>
    </div>
    {node.children?.length > 0 && (
      <ul className="pl-6">
        {node.children.map((child) => (
          <TreeNode key={child.id} node={child} buttons={buttons} />
        ))}
      </ul>
    )}
  </li>
);

export default AdminCategoriesListPage;
