// AddressFormModal — add or change a delivery address.
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';

import FormField from '@components/common/FormField';
import Modal from '@components/common/Modal';
import { useAuthStore } from '@context/useAuthStore';
import { toastError } from '@utils/toastError';
import { addressSchema } from '@utils/validators';

const FORM_ID = 'address-form';

/**
 * @param {object} props
 * @param {object|null} props.address  The address to change; null adds one.
 * @param {object} props.save          The `save` mutation of `useAddresses`.
 * @param {(address: object) => void} [props.onSaved]
 */
const AddressFormModal = ({ open, address, save, onClose, onSaved }) => {
  const user = useAuthStore((s) => s.user);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(addressSchema) });

  useEffect(() => {
    if (!open) return;
    reset({
      label: address?.label ?? 'Home',
      full_name: address?.full_name ?? user?.full_name ?? '',
      phone: address?.phone ?? user?.phone ?? '',
      street_address: address?.street_address ?? '',
      address_line2: address?.address_line2 ?? '',
      city: address?.city ?? '',
      district: address?.district ?? '',
      postal_code: address?.postal_code ?? '',
      country: address?.country ?? 'Bangladesh',
      is_default: address?.is_default ?? false,
    });
  }, [open, address, user, reset]);

  const onSubmit = async (values) => {
    try {
      const saved = await save.mutateAsync({ id: address?.id, values });
      toast.success(address ? 'Address updated.' : 'Address added.');
      onClose();
      onSaved?.(saved);
    } catch (err) {
      const fields = err.response?.data?.error?.fields ?? {};
      Object.entries(fields).forEach(([name, messages]) =>
        setError(name, { message: [messages].flat()[0] }),
      );
      toastError(err, 'Could not save the address.');
    }
  };

  const field = (name, label, props) => (
    <FormField
      label={label}
      htmlFor={`address-${name}`}
      error={errors[name]?.message}
      registration={register(name)}
      {...props}
    />
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={address ? 'Edit address' : 'Add address'}
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={save.isPending}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:border-accent-500 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={FORM_ID}
            disabled={save.isPending}
            className="rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-600 disabled:opacity-60"
          >
            {save.isPending ? 'Saving…' : 'Save address'}
          </button>
        </>
      }
    >
      <form
        id={FORM_ID}
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="grid gap-4 sm:grid-cols-2"
      >
        {field('label', 'Label', { required: true, hint: 'For example Home or Office' })}
        {field('full_name', 'Recipient', { required: true, autoComplete: 'name' })}
        {field('phone', 'Phone', { required: true, type: 'tel', autoComplete: 'tel' })}
        {field('street_address', 'Street address', {
          required: true,
          placeholder: 'House and road',
          autoComplete: 'address-line1',
        })}
        {field('address_line2', 'Apartment, floor', { autoComplete: 'address-line2' })}
        {field('city', 'City', { required: true, autoComplete: 'address-level2' })}
        {field('district', 'District', { required: true, autoComplete: 'address-level1' })}
        {field('postal_code', 'Postal code', { autoComplete: 'postal-code' })}
        {field('country', 'Country', { required: true, autoComplete: 'country-name' })}
        <label className="flex items-center gap-2 text-sm text-text-primary sm:col-span-2">
          <input
            type="checkbox"
            // The address book always has a default: choose another one instead.
            disabled={address?.is_default}
            className="h-4 w-4 rounded border-border text-accent-500 focus:ring-accent-500"
            {...register('is_default')}
          />
          Use this as my default address
        </label>
      </form>
    </Modal>
  );
};

export default AddressFormModal;
