// ResetPasswordPage — set a new password with the emailed 6-digit code.
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import { KeyRound, Mail } from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import FormField, { PasswordField } from '@components/common/FormField';
import PasswordStrength from '@components/common/PasswordStrength';
import { ROUTES } from '@routes/routePaths';
import { authService } from '@services/authService';
import { mapServerErrorsToForm } from '@services/axiosInstance';
import { passwordResetSchema } from '@utils/validators';
import AuthCard, { SubmitButton } from './AuthCard';

const ResetPasswordPage = () => {
  usePageTitle('Set a new password · PCCraft');
  const navigate = useNavigate();
  const location = useLocation();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(passwordResetSchema),
    defaultValues: {
      email: location.state?.email || '',
      code: '',
      new_password: '',
      confirm_new_password: '',
    },
  });
  const password = useWatch({ control, name: 'new_password' });

  const onSubmit = async (values) => {
    try {
      await authService.confirmPasswordReset(values);
      toast.success('Password changed. Sign in with the new one.');
      navigate(ROUTES.AUTH.LOGIN, { replace: true });
    } catch (err) {
      mapServerErrorsToForm(err, setError);
    }
  };

  return (
    <AuthCard title="Set a new password" subtitle="Enter the code we emailed you.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormField
          label="Email address"
          type="email"
          required
          error={errors.email?.message}
          registration={register('email')}
          autoComplete="email"
          leadingIcon={<Mail className="h-4 w-4" />}
        />
        <FormField
          label="6-digit code"
          required
          error={errors.code?.message}
          registration={register('code')}
          autoComplete="one-time-code"
          leadingIcon={<KeyRound className="h-4 w-4" />}
        />
        <PasswordField
          label="New password"
          required
          error={errors.new_password?.message}
          registration={register('new_password')}
          autoComplete="new-password"
        />
        {password && <PasswordStrength password={password} />}
        <PasswordField
          label="Confirm new password"
          required
          error={errors.confirm_new_password?.message}
          registration={register('confirm_new_password')}
          autoComplete="new-password"
        />
        {errors.root?.message && (
          <p role="alert" className="text-sm text-danger-700">
            {errors.root.message}
          </p>
        )}
        <SubmitButton busy={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Change password'}
        </SubmitButton>
        <p className="text-center text-sm text-text-secondary">
          No code?{' '}
          <Link to={ROUTES.AUTH.FORGOT_PASSWORD} className="text-accent-500 hover:underline">
            Send a new one
          </Link>
        </p>
      </form>
    </AuthCard>
  );
};

export default ResetPasswordPage;
