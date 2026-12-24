import { describe, expect, it } from 'vitest';

import {
  addressSchema,
  bdPhoneSchema,
  customerRegisterSchema,
  emailSchema,
  evaluatePassword,
  passwordResetSchema,
  storeSettingsSchema,
  vendorDocumentsSchema,
  vendorResubmitSchema,
} from './validators';

const firstMessage = (schema, value) => schema.safeParse(value).error?.issues[0]?.message;
const errorsByField = (schema, value) =>
  Object.fromEntries(
    (schema.safeParse(value).error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]),
  );

const CUSTOMER = {
  full_name: 'Rahim Uddin',
  email: 'rahim@example.com',
  phone: '01712345678',
  password: 'Secret123',
  confirm_password: 'Secret123',
  date_of_birth: '',
  gender: '',
  accept_terms: true,
};

describe('phone numbers', () => {
  it.each(['01712345678', '+8801712345678', '8801712345678', ' 01712345678 '])('accepts %s', (phone) => {
    expect(bdPhoneSchema.safeParse(phone).success).toBe(true);
  });

  it.each(['17123456789', '01212345678', '0171234567', '+1 202 555 0100', ''])('refuses %s', (phone) => {
    expect(bdPhoneSchema.safeParse(phone).success).toBe(false);
  });
});

describe('email addresses', () => {
  it('are trimmed and written in small letters', () => {
    expect(emailSchema.parse('  Rahim@Example.COM ')).toBe('rahim@example.com');
  });

  it.each(['', 'rahim', 'rahim@', 'a b@example.com'])('refuses "%s"', (email) => {
    expect(firstMessage(emailSchema, email)).toBe('Enter a valid email address');
  });
});

describe('customer registration', () => {
  it('accepts a filled-in form', () => {
    expect(customerRegisterSchema.safeParse(CUSTOMER).success).toBe(true);
  });

  it('names the field that is wrong', () => {
    const errors = errorsByField(customerRegisterSchema, {
      ...CUSTOMER,
      full_name: ' ',
      password: 'secret123',
      accept_terms: false,
    });
    expect(errors).toMatchObject({
      full_name: 'Full name is required',
      password: 'Password must contain at least one uppercase letter',
      accept_terms: 'You must accept the terms to continue',
    });
  });

  it('compares the two passwords', () => {
    const errors = errorsByField(customerRegisterSchema, { ...CUSTOMER, confirm_password: 'Secret124' });
    expect(errors).toEqual({ confirm_password: 'Passwords do not match' });
  });

  it('is for people of 13 and over', () => {
    const born = (years) => {
      const date = new Date();
      date.setFullYear(date.getFullYear() - years);
      return date.toISOString().slice(0, 10);
    };
    const check = (years) =>
      customerRegisterSchema.safeParse({ ...CUSTOMER, date_of_birth: born(years) }).success;
    expect(check(14)).toBe(true);
    expect(check(12)).toBe(false);
    expect(check(-1)).toBe(false);
  });
});

describe('vendor documents', () => {
  const file = (type, size = 10) => new File([new Uint8Array(size)], 'paper', { type });
  const form = (doc) => ({
    trade_license_doc: doc,
    nid_doc: file('image/png'),
    nid_number: '1234567890',
    accept_vendor_terms: true,
  });

  it('accepts scans and photos', () => {
    expect(vendorDocumentsSchema.safeParse(form(file('application/pdf'))).success).toBe(true);
  });

  it('explains what is wrong with a file', () => {
    const problem = (doc) => errorsByField(vendorDocumentsSchema, form(doc)).trade_license_doc;
    expect(problem(undefined)).toBe('Please attach a file');
    expect(problem(file('text/html'))).toBe('Use PDF, JPG, PNG, or WEBP');
    expect(problem(file('application/pdf', 5 * 1024 * 1024 + 1))).toBe('File must be 5 MB or smaller');
  });

  it('asks for at least one document when sending them again', () => {
    const none = { trade_license_doc: null, nid_doc: null };
    expect(firstMessage(vendorResubmitSchema, none)).toBe('Choose at least one document');
    expect(vendorResubmitSchema.safeParse({ ...none, nid_doc: file('image/webp') }).success).toBe(true);
  });
});

it('reads the low-stock limit of a store as a number', () => {
  const settings = {
    store_description: '',
    store_contact_email: '',
    vendor_return_policy: '',
    low_stock_threshold: '5',
  };
  expect(storeSettingsSchema.parse(settings).low_stock_threshold).toBe(5);
  expect(firstMessage(storeSettingsSchema, { ...settings, low_stock_threshold: '1.5' })).toBe(
    'Use a whole number',
  );
  expect(firstMessage(storeSettingsSchema, { ...settings, low_stock_threshold: 'few' })).toBe(
    'Enter a number',
  );
});

it('wants the six digits of a reset code', () => {
  const reset = {
    email: 'rahim@example.com',
    new_password: 'Secret123',
    confirm_new_password: 'Secret123',
  };
  expect(passwordResetSchema.safeParse({ ...reset, code: ' 123456 ' }).success).toBe(true);
  expect(passwordResetSchema.safeParse({ ...reset, code: '12345' }).success).toBe(false);
});

it('fills in what an address may leave out', () => {
  const address = addressSchema.parse({
    label: 'Home',
    full_name: 'Rahim Uddin',
    phone: '+880 1712-345678',
    street_address: 'House 1, Road 2',
    city: 'Dhaka',
    district: 'Dhaka',
    country: 'Bangladesh',
  });
  expect(address).toMatchObject({ address_line2: '', postal_code: '', is_default: false });
});

it.each([
  ['', 0, 'weak'],
  ['abc', 0, 'weak'],
  ['abcdefgh', 1, 'weak'],
  ['abcdefg1', 2, 'fair'],
  ['Abcdefg1', 3, 'good'],
  ['Abcdefg1!', 4, 'strong'],
])('rates the password "%s"', (password, score, label) => {
  expect(evaluatePassword(password)).toMatchObject({ score, label });
});
