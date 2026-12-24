// toastError — tell the user that an action failed.
import toast from 'react-hot-toast';

/**
 * The API client already shows the server's message (`error.reported`), so
 * this only speaks up when nobody has: an error the app raised itself, or a
 * request sent with `suppressToast`.
 */
export const toastError = (error, fallback) => {
  if (error?.reported) return;
  const ownError = error && !error.isAxiosError ? error.message : '';
  toast.error(error?.response?.data?.error?.message || ownError || fallback);
};

export default toastError;
