/**
 * PCCraft Marketplace — Zod schemas for client-side validation.
 *
 * Server validation (DRF serializers) remains the source of truth; these
 * schemas exist only to fail fast and give the user inline feedback before
 * the request leaves the browser.
 *
 * Field names here mirror `backend/apps/accounts/serializers.py` exactly:
 *   - Customer: full_name / email / phone / password / confirm_password /
 *               date_of_birth / gender (MALE|FEMALE|PREFER_NOT_TO_SAY) /
 *               accept_terms
 *   - Vendor:   owner_name / email / phone / password / confirm_password /
 *               business_name / business_type (SOLE_PROP|PARTNERSHIP|
 *               PVT_LTD|OTHER) / business_phone (optional) /
 *               trade_license_number / business_address /
 *               trade_license_doc / nid_number / nid_doc /
 *               accept_vendor_terms
 *
 * Phone validation matches the backend BDPhoneValidator (E.164-compatible).
 */

import { z } from './zod';

// Bangladesh mobile: local 01XXXXXXXXX (11 digits) or international
// +8801XXXXXXXXX / 8801XXXXXXXXX (13 digits). The leading 0 / +880 prefix is
// required — `(\+?880)?` would otherwise accept bogus 11-digit numbers that
// start with 1 (e.g. 17123456789).
export const bdPhoneSchema = z
  .string()
  .trim()
  .regex(
    /^(?:\+?880|0)1[3-9]\d{8}$/,
    'Enter a valid BD mobile number (e.g. 01XXXXXXXXX or +8801XXXXXXXXX)',
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one digit');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
  role: z.enum(['customer', 'vendor', 'admin']),
});

// ─── Customer registration ────────────────────────────────────────────
export const customerRegisterSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Full name is required').max(150),
    email: emailSchema,
    phone: bdPhoneSchema,
    password: passwordSchema,
    confirm_password: z.string(),
    date_of_birth: z
      .string()
      .optional()
      .refine(
        (v) => {
          if (!v) return true;
          const dob = new Date(v);
          if (Number.isNaN(dob.getTime())) return false;
          const today = new Date();
          const thirteenYearsMs = 13 * 365.25 * 24 * 60 * 60 * 1000;
          return today - dob >= thirteenYearsMs && dob <= today;
        },
        { message: 'You must be at least 13 years old' },
      ),
    gender: z
      .enum(['MALE', 'FEMALE', 'PREFER_NOT_TO_SAY'])
      .optional()
      .or(z.literal('')),
    accept_terms: z.literal(true, 'You must accept the terms to continue'),
  })
  .refine((d) => d.password === d.confirm_password, {
    path: ['confirm_password'],
    message: 'Passwords do not match',
  });

// ─── Vendor registration (4 steps collapsed for one POST) ─────────────
const businessAddressSchema = z.object({
  street: z.string().trim().min(2, 'Street is required').max(255),
  city: z.string().trim().min(2, 'City is required').max(80),
  district: z.string().trim().min(2, 'District is required').max(80),
  postal_code: z.string().trim().max(20).optional().default(''),
});

const documentSchema = z
  .instanceof(File, { error: 'Please attach a file' })
  .refine((f) => f.size <= 5 * 1024 * 1024, {
    message: 'File must be 5 MB or smaller',
  })
  .refine(
    (f) =>
      ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(f.type),
    { message: 'Use PDF, JPG, PNG, or WEBP' },
  );

export const vendorAccountSchema = z
  .object({
    owner_name: z.string().trim().min(2, 'Full name is required').max(150),
    email: emailSchema,
    phone: bdPhoneSchema,
    password: passwordSchema,
    confirm_password: z.string(),
  })
  .refine((d) => d.password === d.confirm_password, {
    path: ['confirm_password'],
    message: 'Passwords do not match',
  });

export const vendorBusinessSchema = z.object({
  business_name: z.string().trim().min(2, 'Business name is required').max(180),
  business_type: z.enum(['SOLE_PROP', 'PARTNERSHIP', 'PVT_LTD', 'OTHER']),
  business_phone: bdPhoneSchema.optional().or(z.literal('')),
  trade_license_number: z.string().trim().min(3, 'Trade license number is required').max(80),
});

export const vendorAddressSchema = businessAddressSchema;

export const vendorDocumentsSchema = z.object({
  trade_license_doc: documentSchema,
  nid_number: z.string().trim().min(4, 'NID number is required').max(40),
  nid_doc: documentSchema,
  // Backend BooleanField requires `accept_vendor_terms` on the multipart
  // POST; we mirror that here so the user gets an inline error before the
  // request leaves the browser.
  accept_vendor_terms: z.literal(true, 'You must accept the vendor agreement'),
});

/** Documents a vendor sends again: at least one. */
export const vendorResubmitSchema = z
  .object({
    trade_license_doc: documentSchema.nullable(),
    nid_doc: documentSchema.nullable(),
  })
  .refine((d) => d.trade_license_doc || d.nid_doc, {
    path: ['trade_license_doc'],
    message: 'Choose at least one document',
  });

export const storeSettingsSchema = z.object({
  store_description: z.string().trim().max(2000),
  store_contact_email: emailSchema.or(z.literal('')),
  vendor_return_policy: z.string().trim().max(2000),
  low_stock_threshold: z.coerce
    .number('Enter a number')
    .int('Use a whole number')
    .min(1, 'At least 1')
    .max(32767),
});

// ─── Profile / password change ───────────────────────────────────────
export const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your name').max(150),
  phone: bdPhoneSchema.optional().or(z.literal('')),
  date_of_birth: z.string().optional(),
  gender: z.enum(['MALE', 'FEMALE', 'PREFER_NOT_TO_SAY']).optional().or(z.literal('')),
});

export const passwordChangeSchema = z
  .object({
    current_password: z.string().min(1, 'Current password is required'),
    new_password: passwordSchema,
    confirm_new_password: z.string(),
  })
  .refine((d) => d.new_password === d.confirm_new_password, {
    path: ['confirm_new_password'],
    message: 'Passwords do not match',
  });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const passwordResetSchema = z
  .object({
    email: emailSchema,
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the email'),
    new_password: passwordSchema,
    confirm_new_password: z.string(),
  })
  .refine((d) => d.new_password === d.confirm_new_password, {
    path: ['confirm_new_password'],
    message: 'Passwords do not match',
  });

// ─── Shipping address (Module 4) ─────────────────────────────────────
// Mirrors `backend/apps/orders/serializers.py::ShippingAddressSerializer`.
// Phone is relaxed (backend only rejects <7 chars) so customers who saved
// a non-BD number earlier are not locked out.
export const addressSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(80),
  full_name: z.string().trim().min(2, 'Who should receive it?').max(150),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[\d+\-() ]+$/, 'Enter a valid phone number')
    .refine((v) => v.replace(/\D/g, '').length >= 7, 'Enter a valid phone number'),
  street_address: z
    .string()
    .trim()
    .min(2, 'Street address is required')
    .max(255),
  address_line2: z.string().trim().max(255).optional().default(''),
  city: z.string().trim().min(2, 'City is required').max(80),
  district: z.string().trim().min(2, 'District is required').max(80),
  postal_code: z.string().trim().max(20).optional().default(''),
  country: z.string().trim().min(2, 'Country is required').max(80),
  is_default: z.boolean().optional().default(false),
});

// ─── Password strength meter ─────────────────────────────────────────
/**
 * Returns { score: 0..4, label: 'weak'|'fair'|'good'|'strong', checks: {...} }
 * Used by the password input to render the live strength bar.
 */
export function evaluatePassword(pwd = '') {
  if (!pwd) return { score: 0, label: 'weak', checks: {} };
  const checks = {
    length: pwd.length >= 8,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /[0-9]/.test(pwd),
    symbol: /[^A-Za-z0-9]/.test(pwd),
  };
  const passed = Object.values(checks).filter(Boolean).length;
  let score = 0;
  let label = 'weak';
  if (passed >= 5) {
    score = 4;
    label = 'strong';
  } else if (passed >= 4) {
    score = 3;
    label = 'good';
  } else if (passed >= 3) {
    score = 2;
    label = 'fair';
  } else if (passed >= 2) {
    score = 1;
    label = 'weak';
  } else {
    score = 0;
    label = 'weak';
  }
  return { score, label, checks };
}
