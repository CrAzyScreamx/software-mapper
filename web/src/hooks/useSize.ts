import { useCallback, useState } from 'react';

export type Size = { width: number; height: number; em: number };

/** The inside of an element in pixels, with the page's base text size. Null until measured. */
export function useSize() {
  const [size, setSize] = useState<Size | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setSize({ width, height, em: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, size] as const;
}
