// useBrandForm — state and saving of the admin's brand form, which is shown
// both as a dialog and as a page.
import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { appendImage, imageValue } from '@components/common/FormControls';
import { useArchiveActions } from '@hooks/useArchiveActions';
import { adminService } from '@services/adminService';

const EMPTY = {
  name: '',
  slug: '',
  description: '',
  website: '',
  is_featured: false,
  is_active: true,
  display_order: 0,
  logo: imageValue(null),
  banner: imageValue(null),
};

const toForm = (brand) => ({
  ...EMPTY,
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, brand[key] ?? EMPTY[key]])),
  logo: imageValue(brand.logo),
  banner: imageValue(brand.banner),
});

const toBody = ({ logo, banner, ...fields }) => {
  const body = new FormData(); // the images need a multipart request
  Object.entries(fields).forEach(([key, value]) => body.append(key, String(value)));
  appendImage(body, 'logo', logo);
  appendImage(body, 'banner', banner);
  return body;
};

/** @param {{ slug?: string, onSaved: Function }} options  No slug: a new brand. */
export function useBrandForm({ slug, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const { refresh } = useArchiveActions('brand');

  const detail = useQuery({
    queryKey: ['admin', 'brand', slug],
    queryFn: () => adminService.getBrand(slug),
    enabled: Boolean(slug),
  });
  useEffect(() => {
    if (detail.data) setForm(toForm(detail.data));
  }, [detail.data]);

  const save = useMutation({
    mutationFn: () =>
      slug ? adminService.updateBrand(slug, toBody(form)) : adminService.createBrand(toBody(form)),
    onSuccess: () => {
      toast.success(slug ? 'Brand updated' : 'Brand created');
      refresh();
      onSaved();
    },
  });

  return {
    form,
    set: (patch) => setForm((current) => ({ ...current, ...patch })),
    detail,
    save,
    canSave: Boolean(form.name.trim()) && !save.isPending,
  };
}

export default useBrandForm;
