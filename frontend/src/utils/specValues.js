// specValues — a product's specs as text to edit, and back again.
//
// A category's spec template gives each spec a type; the API stores numbers,
// booleans, lists and objects, while the vendor's form edits plain text.

/** @returns {string} what the form shows for a stored value */
export const specToText = (value) => {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([name, entry]) => `${name}: ${entry}`)
      .join(', ');
  }
  return String(value);
};

const numeric = (text) => (text !== '' && Number.isFinite(Number(text)) ? Number(text) : text);
const split = (text) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** @returns the value to store, or `undefined` when nothing was entered */
export const textToSpec = (type, raw) => {
  const text = String(raw ?? '').trim();
  if (!text) return undefined;
  switch (type) {
    case 'int':
    case 'float':
      return numeric(text);
    case 'bool':
      return text === 'true';
    case 'list[str]':
      return split(text);
    case 'dict':
      return Object.fromEntries(
        split(text).map((part) => {
          const [name, ...rest] = part.split(':');
          return [name.trim(), numeric(rest.join(':').trim())];
        }),
      );
    default:
      return text;
  }
};
