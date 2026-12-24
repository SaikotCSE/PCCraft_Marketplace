// ForgotPasswordPage — request the emailed code that resets a password.
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import { Mail } from 'lucide-react';

import { usePageTitle } from '@/hooks/usePageTitle';
import FormField from '@components/common/FormField';
import { ROUTES } from '@routes/routePaths';
import { authService } from '@services/authService';
import { forgotPasswordSchema } from '@utils/validators';
import AuthCard, { SubmitButton } from './AuthCard';

const ForgotPasswordPage = () => {
  usePageTitle('Forgot password · PCCraft');
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = async ({ email }) => {
    try {
      await authService.requestPasswordReset(email);
      // The API doesn't say whether the account exists, so neither do we.
      toast.success('If that address has an account, a code is on its way.');
      navigate(ROUTES.AUTH.RESET_PASSWORD, { state: { email } });
    } catch {
      // The API client has already shown the reason.
    }
  };

  return (
    <AuthCard
      title="Forgot your password?"
      subtitle="Enter your account email and we'll send you a 6-digit code."
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormField
          label="Email address"
          type="email"
          required
          error={errors.email?.message}
          registration={register('email')}
          autoComplete="email"
          placeholder="you@example.com"
          leadingIcon={<Mail className="h-4 w-4" />}
        />
        <SubmitButton busy={isSubmitting}>
          {isSubmitting ? 'Sending…' : 'Send code'}
        </SubmitButton>
      </form>
    </AuthCard>
  );
};

export default ForgotPasswordPage;
