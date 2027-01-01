import { useEffect, useRef, type RefObject } from 'react';

/** When the focused control disappears as `key` changes, focus moves to `ref` instead of the top of the page. */
export function useKeepFocus(ref: RefObject<HTMLElement | null>, key: string | number) {
  const shown = useRef(key);
  useEffect(() => {
    if (shown.current !== key && document.activeElement === document.body) ref.current?.focus();
    shown.current = key;
  }, [ref, key]);
}
