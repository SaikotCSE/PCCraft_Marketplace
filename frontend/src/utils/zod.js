import { z } from 'zod';

// By default zod tries whether it may compile code. The site's security policy
// forbids that, and the browser would log an error on every page with a form.
z.config({ jitless: true });

export { z };
