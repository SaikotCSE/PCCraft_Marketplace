// BrandFields — the inputs of the brand form (see hooks/useBrandForm).
import { Field, ImagePicker, INPUT, Toggle } from '@components/common/FormControls';

const BrandFields = ({ form, set }) => (
  <div className="space-y-5">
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
      <Field label="Slug" hint="Used in links. Leave blank to make it from the name.">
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
    </div>
    <Field label="Description">
      <textarea
        rows={3}
        value={form.description}
        onChange={(e) => set({ description: e.target.value })}
        placeholder="Brief history, product lines, distinguishing traits…"
        className={INPUT}
      />
    </Field>
    <Field label="Website">
      <input
        type="url"
        value={form.website}
        onChange={(e) => set({ website: e.target.value })}
        placeholder="https://example.com"
        className={INPUT}
      />
    </Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <ImagePicker
        label="Logo"
        hint="A square logo works best."
        maxMb={2}
        value={form.logo}
        onChange={(logo) => set({ logo })}
      />
      <ImagePicker
        label="Banner"
        hint="Optional, wide."
        maxMb={8}
        wide
        value={form.banner}
        onChange={(banner) => set({ banner })}
      />
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Display order" hint="Lower comes first; 0 puts a new brand last.">
        <input
          type="number"
          min="0"
          value={form.display_order}
          onChange={(e) => set({ display_order: Number(e.target.value) || 0 })}
          className={INPUT}
        />
      </Field>
      <Toggle
        label="Featured"
        checked={form.is_featured}
        onChange={(is_featured) => set({ is_featured })}
        on="Featured"
        off="Standard"
      />
      <Toggle
        label="Active"
        checked={form.is_active}
        onChange={(is_active) => set({ is_active })}
        on="Shown in the shop"
        off="Hidden from the shop"
      />
    </div>
  </div>
);

export default BrandFields;
