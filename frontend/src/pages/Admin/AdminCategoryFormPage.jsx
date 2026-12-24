// AdminCategoryFormPage — create a category (/admin/categories/new) or edit one
// (/admin/categories/:slug/edit).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Save, X } from 'lucide-react';
import toast from 'react-hot-toast';

import {
  appendImage,
  Field,
  ImagePicker,
  imageValue,
  INPUT,
  Toggle,
} from '@components/common/FormControls';
import ErrorState from '@components/common/ErrorState';
import Skeleton from '@components/common/Skeleton';
import { useArchiveActions } from '@hooks/useArchiveActions';
import { usePageTitle } from '@hooks/usePageTitle';
import { paths } from '@routes/routePaths';
import { adminService } from '@services/adminService';
import { cn } from '@utils/cn';

const EMPTY = {
  name: '',
  slug: '',
  parent: '',
  description: '',
  display_order: 0,
  is_active: true,
  icon: imageValue(null),
  image: imageValue(null),
  spec_template: [],
};
const SPEC_TYPES = [
  { value: 'str', label: 'Text' },
  { value: 'int', label: 'Whole number' },
  { value: 'float', label: 'Decimal number' },
  { value: 'bool', label: 'Yes / no' },
  { value: 'list[str]', label: 'List' },
  { value: 'dict', label: 'Named values' },
];

const toBody = ({ icon, image, spec_template: specs, ...fields }) => {
  const body = new FormData(); // the images need a multipart request
  Object.entries(fields).forEach(([key, value]) => body.append(key, String(value)));
  body.append('spec_template', JSON.stringify(specs));
  appendImage(body, 'icon', icon);
  appendImage(body, 'image', image);
  return body;
};

const AdminCategoryFormPage = () => {
  const { slug } = useParams();
  usePageTitle(`${slug ? 'Edit' : 'New'} category · Admin · PCCraft`);
  const navigate = useNavigate();
  const { refresh } = useArchiveActions('category');
  const [form, setForm] = useState(EMPTY);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const detail = useQuery({
    queryKey: ['admin', 'category', slug],
    queryFn: () => adminService.getCategory(slug),
    enabled: Boolean(slug),
  });
  const tree = useQuery({
    queryKey: ['admin', 'categories', 'tree'],
    queryFn: adminService.categoryTree,
  });

  useEffect(() => {
    const category = detail.data;
    if (!category) return;
    setForm({
      name: category.name,
      slug: category.slug,
      parent: category.parent?.id ?? '',
      description: category.description,
      display_order: category.display_order,
      is_active: category.is_active,
      icon: imageValue(category.icon),
      image: imageValue(category.image),
      spec_template: category.spec_template ?? [],
    });
  }, [detail.data]);

  const save = useMutation({
    mutationFn: () =>
      slug
        ? adminService.updateCategory(slug, toBody(form))
        : adminService.createCategory(toBody(form)),
    onSuccess: () => {
      toast.success(slug ? 'Category updated' : 'Category created');
      refresh();
      navigate(paths.adminCategories());
    },
  });

  if (slug && detail.isPending) return <Skeleton className="h-96 w-full" rounded="rounded-2xl" />;
  if (detail.isError) {
    return (
      <ErrorState
        title="Could not load the category"
        description="It may have been deleted."
        onRetry={detail.refetch}
      >
        <Link to={paths.adminCategories()} className="mt-3 text-sm font-medium text-accent-600">
          Back to categories
        </Link>
      </ErrorState>
    );
  }

  // Categories nest one level deep: only a top-level one can be a parent, and
  // one that has children has to stay at the top itself.
  const roots = tree.data ?? [];
  const hasChildren = roots.some((root) => root.slug === slug && root.children?.length > 0);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <Link
          to={paths.adminCategories()}
          className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to categories
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-bold text-text-primary">
          {detail.data ? `Edit ${detail.data.name}` : 'New category'}
        </h1>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-5 rounded-xl border border-surface-200 bg-surface p-5 shadow-sm"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required>
            <input
              required
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              maxLength={120}
              className={INPUT}
            />
          </Field>
          <Field
            label="Slug"
            hint={
              slug
                ? 'The PC builder finds its parts by slug, so take care when you change it.'
                : 'Leave blank to make it from the name.'
            }
          >
            <input
              value={form.slug}
              onChange={(e) => set({ slug: e.target.value })}
              maxLength={140}
              pattern="[a-zA-Z0-9_\-]*"
              title="Letters, numbers, hyphens and underscores"
              placeholder="auto"
              className={INPUT}
            />
          </Field>
          <Field
            label="Parent category"
            hint={hasChildren ? 'It has subcategories, so it stays at the top level.' : undefined}
          >
            <select
              value={form.parent}
              onChange={(e) => set({ parent: e.target.value })}
              disabled={hasChildren}
              className={INPUT}
            >
              <option value="">None (top level)</option>
              {roots
                .filter((root) => root.slug !== slug && (root.is_active || root.id === form.parent))
                .map((root) => (
                  <option key={root.id} value={root.id}>
                    {root.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Display order" hint="Lower comes first.">
            <input
              type="number"
              min="0"
              value={form.display_order}
              onChange={(e) => set({ display_order: Number(e.target.value) || 0 })}
              className={INPUT}
            />
          </Field>
        </div>
        <Field label="Description">
          <textarea
            rows={3}
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="What products belong in this category?"
            className={INPUT}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <ImagePicker
            label="Icon"
            hint="Optional, square."
            maxMb={2}
            value={form.icon}
            onChange={(icon) => set({ icon })}
          />
          <ImagePicker
            label="Banner image"
            hint="Optional, wide."
            maxMb={8}
            wide
            value={form.image}
            onChange={(image) => set({ image })}
          />
        </div>
        <Toggle
          label="Active"
          checked={form.is_active}
          onChange={(is_active) => set({ is_active })}
          on="Shown in the shop"
          off="Hidden from the shop"
        />
        <SpecTemplateEditor
          value={form.spec_template}
          onChange={(spec_template) => set({ spec_template })}
        />

        <div className="flex items-center justify-end gap-2 border-t border-surface-200 pt-4">
          <Link
            to={paths.adminCategories()}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-100"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={save.isPending}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {save.isPending ? 'Saving…' : slug ? 'Save changes' : 'Create category'}
          </button>
        </div>
      </form>
    </div>
  );
};

/** The spec fields that vendors fill in for a product of this category. */
const SpecTemplateEditor = ({ value, onChange }) => {
  const update = (index, patch) =>
    onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const move = (index, by) => {
    const next = [...value];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };

  return (
    <fieldset>
      <legend className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
        Spec fields
      </legend>
      <p className="mt-1 text-xs text-text-secondary">
        What vendors fill in for each product. The PC builder’s compatibility rules look specs up by
        key, so renaming a key can switch a check off. “Shop filter” lets shoppers narrow the
        category down by that field.
      </p>
      <ul className="mt-3 space-y-2">
        {value.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <input
              required
              aria-label={`Key of spec field ${index + 1}`}
              value={row.key}
              onChange={(e) => update(index, { key: e.target.value })}
              placeholder="key, e.g. tdp_w"
              className={`${INPUT} min-w-32 flex-1 font-mono sm:w-auto`}
            />
            <input
              aria-label={`Label of spec field ${index + 1}`}
              value={row.label ?? ''}
              onChange={(e) => update(index, { label: e.target.value })}
              placeholder="Label, e.g. TDP (W)"
              className={`${INPUT} min-w-32 flex-1 sm:w-auto`}
            />
            <select
              aria-label={`Type of spec field ${index + 1}`}
              value={row.type ?? 'str'}
              onChange={(e) => update(index, { type: e.target.value })}
              className={`${INPUT} !w-36`}
            >
              {SPEC_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
            <label
              className={cn(
                'inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary',
                row.type === 'dict' && 'opacity-50',
              )}
              title={row.type === 'dict' ? 'Named values can’t be a filter' : undefined}
            >
              <input
                type="checkbox"
                aria-label={`Offer spec field ${index + 1} as a shop filter`}
                checked={Boolean(row.filter) && row.type !== 'dict'}
                disabled={row.type === 'dict'}
                onChange={(e) => update(index, { filter: e.target.checked })}
                className="h-4 w-4 accent-accent-500"
              />
              Shop filter
            </label>
            <span className="flex">
              {[
                ['Move up', ArrowUp, () => move(index, -1), index === 0],
                ['Move down', ArrowDown, () => move(index, 1), index === value.length - 1],
                ['Remove', X, () => onChange(value.filter((_, i) => i !== index)), false],
              ].map(([label, Icon, onClick, disabled]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={`${label} spec field ${index + 1}`}
                  onClick={onClick}
                  disabled={disabled}
                  className="rounded-md p-1.5 text-text-secondary hover:bg-surface-100 disabled:opacity-30"
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => onChange([...value, { key: '', label: '', type: 'str' }])}
        className="mt-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-surface-50"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a spec field
      </button>
    </fieldset>
  );
};

export default AdminCategoryFormPage;
