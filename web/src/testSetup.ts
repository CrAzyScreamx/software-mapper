import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(cleanup);
// Pages load on demand, which takes longer than the usual second on a busy computer.
configure({ asyncUtilTimeout: 4_000 });

// jsdom doesn't lay out pages, so every map gets the same space.
vi.stubGlobal(
  'ResizeObserver',
  class {
    private readonly report: (entries: { contentRect: { width: number; height: number } }[]) => void;
    constructor(report: (entries: { contentRect: { width: number; height: number } }[]) => void) {
      this.report = report;
    }
    observe() {
      this.report([{ contentRect: { width: 1000, height: 600 } }]);
    }
    disconnect() {}
  },
);
Element.prototype.scrollIntoView = () => undefined;
