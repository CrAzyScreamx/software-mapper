import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(cleanup);
// Pages load on demand, which takes longer than the usual second on a busy computer.
configure({ asyncUtilTimeout: 4_000 });

type Entry = { target: Element; contentRect: { width: number; height: number } };
// jsdom doesn't lay out pages, so every map gets the same space.
vi.stubGlobal(
  'ResizeObserver',
  class {
    private readonly report: (entries: Entry[]) => void;
    constructor(report: (entries: Entry[]) => void) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: { width: 1000, height: 600 } }]);
    }
    unobserve() {}
    disconnect() {}
  },
);
// React Flow reads the zoom from this when it measures a box.
vi.stubGlobal(
  'DOMMatrixReadOnly',
  class {
    m22 = 1;
  },
);
Element.prototype.scrollIntoView = () => undefined;
