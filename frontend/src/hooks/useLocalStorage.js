import { useCallback, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set();
/** Used where the browser blocks storage, so a choice lasts until the reload. */
const memory = new Map();

const subscribe = (listener) => {
  listeners.add(listener);
  window.addEventListener('storage', listener); // changes from other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};

const read = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
};

const parse = (json) => {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

/**
 * `useState`, but the value stays in `localStorage`, and every component that
 * uses the same key sees the same value. Never for tokens or personal data.
 *
 * @template T
 * @param {string} key
 * @param {T} initialValue
 * @returns {[T, (next: T) => void]}
 */
export function useLocalStorage(key, initialValue) {
  const json = useSyncExternalStore(subscribe, () => read(key));
  const stored = useMemo(() => parse(json), [json]);

  const setValue = useCallback(
    (next) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        memory.set(key, JSON.stringify(next));
      }
      listeners.forEach((listener) => listener());
    },
    [key],
  );

  return [stored ?? initialValue, setValue];
}
