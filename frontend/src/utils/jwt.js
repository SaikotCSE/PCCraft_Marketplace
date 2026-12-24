/** How many seconds a token is still good for; 0 for anything that isn't one. */
export const secondsLeft = (token) => {
  try {
    const [, payload] = token.split('.');
    const { exp } = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
    return Math.max(0, exp - Date.now() / 1000) || 0;
  } catch {
    return 0;
  }
};
