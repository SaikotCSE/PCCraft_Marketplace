// PasswordForm — changes the password of whoever is signed in.
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, KeyRound, Lock } from 'lucide-react';
import { toast } from 'react-hot-toast';

import { PasswordField } from '@components/common/FormField';
import PasswordStrength from '@components/common/PasswordStrength';
import useAuthStore from '@context/useAuthStore';
import { mapServerErrorsToForm } from '@services/axiosInstance';
import { passwordChangeSchema } from '@utils/validators';

export default function PasswordForm() {
  const changePassword = useAuthStore((s) => s.changePassword);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
    reset,
    watch,
  } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: {
      current_password: '',
      new_password: '',
      confirm_new_password: '',
    },
  });

  const newPasswordValue = watch('new_password');

  const onSubmit = async (values) => {
    try {
      await changePassword(values);
      reset();
      toast.success('Password changed');
    } catch (err) {
      mapServerErrorsToForm(err, setError);
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-4"
    >
      <div className="space-y-4">
        <PasswordField
          label="Current password"
          error={errors.current_password?.message}
          required
          autoComplete="current-password"
          registration={register('current_password')}
          leadingIcon={<Lock className="h-4 w-4" />}
        />

        <PasswordField
          label="New password"
          error={errors.new_password?.message}
          required
          autoComplete="new-password"
          registration={register('new_password')}
          leadingIcon={<KeyRound className="h-4 w-4" />}
          placeholder="At least 8 characters"
        />
        {newPasswordValue ? <PasswordStrength password={newPasswordValue} /> : null}

        <PasswordField
          label="Confirm new password"
          error={errors.confirm_new_password?.message}
          required
          autoComplete="new-password"
          registration={register('confirm_new_password')}
          leadingIcon={<KeyRound className="h-4 w-4" />}
          placeholder="Repeat your new password"
        />
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-surface-200 pt-4">
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-2 rounded-md bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <CheckCircle2 className="h-4 w-4" />
          {isSubmitting ? 'Updating…' : 'Update password'}
        </button>
      </div>
    </form>
  );
}
