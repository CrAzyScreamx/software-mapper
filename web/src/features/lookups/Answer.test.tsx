import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { CodeMap, Lookup } from 'shared/api';
import { expect, test } from 'vitest';
import { Answer } from './Answer.tsx';

const component = (id: string, name: string) => ({
  id,
  name,
  systemId: 's',
  lines: 1,
  state: 'done' as const,
});

test('connections link by id, and a component that left the map is plain text', () => {
  const map: CodeMap = {
    repository: {
      id: 'r',
      name: 'r',
      status: 'ready',
      mappedAt: null,
      error: null,
      hasAgentToken: false,
    },
    systems: [],
    // The same name twice, so a link by name would be wrong.
    components: [component('a', 'Utils'), component('b', 'Utils')],
    links: [],
    files: ['main', 'other'].map((id) => ({ id, componentId: 'a', path: id, lines: 1 })),
  };
  const lookup: Lookup = {
    id: '1',
    question: 'Who?',
    askedAt: '2026-12-28T00:00:00Z',
    answer: {
      componentId: 'a',
      name: 'Utils',
      explanation: 'Text.',
      uses: [{ id: 'b', name: 'Utils' }],
      usedBy: [{ id: 'gone', name: 'Old part' }],
      snippets: [{ fileId: 'other', path: 'other', startLine: 1, code: '' }],
    },
    closest: null,
  };
  render(
    <MemoryRouter>
      <Answer repositoryId="r" lookup={lookup} map={map} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Utils' }).getAttribute('href')).toMatch(/\/b$/);
  expect(screen.getByRole('link', { name: 'Show on map' }).getAttribute('href')).toMatch(/files.*file=other/);
  expect(screen.getByText('Old part').closest('a')).toBeNull();
});
