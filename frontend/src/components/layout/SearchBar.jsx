// SearchBar — the search field, with suggestions below it.
//
// The focus stays in the field: the arrow keys move through the suggestions,
// Enter opens the chosen one or else searches for what was typed, and Esc
// closes the list. (The "combobox" pattern of the ARIA guide.)
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock, Package, Search, Tag, X } from 'lucide-react';

import ProductImage from '@components/products/ProductImage';
import { useDebounce } from '@hooks/useDebounce';
import { useLocalStorage } from '@hooks/useLocalStorage';
import { paths } from '@routes/routePaths';
import { searchService } from '@services/searchService';
import { cn } from '@utils/cn';
import { STORAGE_KEYS } from '@utils/constants';
import { formatPrice } from '@utils/formatters';
import { mediaUrl } from '@utils/mediaUrl';

const RECENT_MAX = 5;
const MIN_LENGTH = 2;
const NONE = -1;

/**
 * @param {object} props
 * @param {string} [props.inputId]       for a label or a keyboard shortcut
 * @param {string} [props.initialQuery]  the words of the search on this page
 * @param {() => void} [props.onDone]    called when the shopper goes somewhere
 * @param {boolean} [props.autoFocus]
 */
const SearchBar = ({ inputId, initialQuery = '', onDone, autoFocus = false }) => {
  const navigate = useNavigate();
  const listId = useId();
  const inputRef = useRef(null);
  const [value, setValue] = useState(initialQuery);
  const [isOpen, setOpen] = useState(false);
  const [active, setActive] = useState(NONE);
  const [recents, setRecents] = useLocalStorage(STORAGE_KEYS.RECENT_SEARCHES, []);

  const typed = value.trim();
  const query = useDebounce(typed, 250).toLowerCase();
  const { data } = useQuery({
    queryKey: ['search-suggestions', query],
    queryFn: () => searchService.suggestions(query),
    enabled: isOpen && query.length >= MIN_LENGTH,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const found = typed.length >= MIN_LENGTH ? data : undefined;

  // Another search, in this field or elsewhere on the page.
  useEffect(() => setValue(initialQuery), [initialQuery]);

  // Nothing is chosen until an arrow key is used, so that Enter searches for
  // what was typed.
  useEffect(() => setActive(NONE), [value, data]);

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, active]);

  const go = (to) => {
    setOpen(false);
    onDone?.();
    navigate(to);
  };
  const search = (words) => {
    if (!words) return;
    setValue(words);
    setRecents([words, ...recents.filter((recent) => recent !== words)].slice(0, RECENT_MAX));
    go(`${paths.search()}?q=${encodeURIComponent(words)}`);
  };
  const open = (to) => {
    setValue('');
    go(to);
  };

  const groups = [
    {
      title: 'Recent searches',
      icon: Clock,
      items: recents
        .filter((words) => words !== typed && words.toLowerCase().includes(typed.toLowerCase()))
        .slice(0, typed ? 2 : RECENT_MAX)
        .map((words) => ({
          key: words,
          name: words,
          onSelect: () => search(words),
          onRemove: () => setRecents(recents.filter((recent) => recent !== words)),
        })),
    },
    {
      title: 'Products',
      icon: Package,
      items: (found?.products ?? []).map((product) => ({
        key: product.id,
        name: product.name,
        product,
        onSelect: () => open(paths.productDetail(product.slug)),
      })),
    },
    {
      title: 'Categories',
      icon: Tag,
      items: (found?.categories ?? []).map((category) => ({
        key: category.id,
        name: category.name,
        onSelect: () => open(`${paths.products()}?category=${encodeURIComponent(category.slug)}`),
      })),
    },
  ].filter((group) => group.items.length > 0);
  const options = groups.flatMap((group) => group.items);

  const isListShown = isOpen && options.length > 0;
  const isNothingFound = isOpen && found && options.length === 0 && query === typed.toLowerCase();

  const onKeyDown = (event) => {
    if (event.key === 'Escape' && isListShown) {
      event.preventDefault(); // the browser would empty the field
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      // From the last one on to the field, and around again.
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const places = options.length + 1;
      setActive((current) => ((current + 1 + step + places) % places) - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (isListShown && options[active]) options[active].onSelect();
      else search(typed);
    }
  };

  return (
    <div
      className="relative w-full"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <form
        role="search"
        aria-label="Site"
        onSubmit={(event) => {
          event.preventDefault();
          search(typed);
        }}
        className="flex h-10 items-center gap-2 rounded-md border border-primary-900/10 bg-surface-50 pl-3 pr-1 text-sm text-text-primary focus-within:border-accent-400 focus-within:ring-2 focus-within:ring-accent-400/50"
      >
        <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <input
          id={inputId}
          ref={inputRef}
          type="search"
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck="false"
          enterKeyHint="search"
          placeholder="Search products, categories, brands…"
          role="combobox"
          aria-label="Search PCCraft"
          aria-autocomplete="list"
          aria-expanded={isListShown}
          aria-controls={isListShown ? listId : undefined}
          aria-activedescendant={isListShown && options[active] ? `${listId}-${active}` : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-full w-full min-w-0 bg-transparent text-text-primary placeholder:text-text-secondary focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setValue('');
              inputRef.current.focus();
            }}
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-text-secondary hover:bg-surface-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="submit"
          aria-label="Search"
          className="grid h-8 shrink-0 place-items-center rounded bg-accent-500 px-3 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-accent-600"
        >
          <span className="hidden sm:inline">Search</span>
          <Search className="h-4 w-4 sm:hidden" aria-hidden="true" />
        </button>
      </form>

      <p role="status" className="sr-only">
        {isListShown && typed ? `${options.length} suggestions, use the arrow keys` : ''}
      </p>

      {(isListShown || isNothingFound) && (
        <div
          // Keeps the focus in the field while something here is clicked.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 z-50 mt-1 max-h-[70vh] overflow-y-auto rounded-md border border-border bg-surface text-sm text-text-primary shadow-xl"
        >
          {isListShown ? (
            <div id={listId} role="listbox" aria-label="Suggestions">
              {groups.map((group) => (
                <div key={group.title} role="group" aria-label={group.title}>
                  <p
                    aria-hidden="true"
                    className="flex items-center gap-1.5 border-b border-surface-200 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-text-secondary"
                  >
                    <group.icon className="h-3.5 w-3.5" /> {group.title}
                  </p>
                  {group.items.map((item) => (
                    <Suggestion
                      key={item.key}
                      id={`${listId}-${options.indexOf(item)}`}
                      isActive={options[active] === item}
                      icon={group.icon}
                      item={item}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <p className="px-3 py-4 text-text-secondary">
              No suggestions for “<span className="break-words font-semibold text-text-primary">{typed}</span>”.
              Press Enter to search anyway.
            </p>
          )}
          {!typed && recents.length > 0 && (
            <button
              type="button"
              onClick={() => setRecents([])}
              className="w-full border-t border-surface-200 px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-surface-100 hover:text-danger-700"
            >
              Clear recent searches
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const Suggestion = ({ id, isActive, icon: Icon, item: { name, product, onSelect, onRemove } }) => (
  <div
    id={id}
    role="option"
    aria-selected={isActive}
    onClick={onSelect}
    className={cn(
      'flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-surface-100',
      isActive && 'bg-accent-50 hover:bg-accent-50',
    )}
  >
    {product ? (
      <ProductImage
        src={mediaUrl(product.image)}
        category={{ slug: product.category }}
        className="h-10 w-10 shrink-0 rounded-md object-cover"
      />
    ) : (
      <Icon className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
    )}
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {product && (
      <span className="shrink-0 font-semibold text-accent-600">{formatPrice(product.price)}</span>
    )}
    {onRemove && (
      // For the mouse; "Clear recent searches" does it for everyone.
      <span
        aria-hidden="true"
        title="Remove"
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
        className="grid h-6 w-6 shrink-0 place-items-center rounded text-text-secondary hover:bg-surface-200 hover:text-danger-700"
      >
        <X className="h-3.5 w-3.5" />
      </span>
    )}
  </div>
);

export default SearchBar;
