import { describe, expect, it } from 'vitest';
import { resolveAdjutantDisplayTitle } from './adjutant';
import type { AdjutantTitle } from '../types';

const titles: AdjutantTitle[] = [
  { id: 't1', title: 'New Name', createdAt: '2026-01-01' },
  { id: 't2', title: 'Other', createdAt: '2026-01-01' },
];

describe('resolveAdjutantDisplayTitle', () => {
  it('shows the NEW name for outstanding restrictions after a rename', () => {
    expect(
      resolveAdjutantDisplayTitle({ adjutantTitleId: 't1', title: 'Old Name' }, titles),
    ).toBe('New Name');
  });

  it('falls back to the snapshot when the title was deleted', () => {
    expect(
      resolveAdjutantDisplayTitle({ adjutantTitleId: 'gone', title: 'Old Name' }, titles),
    ).toBe('Old Name');
  });

  it('falls back to the snapshot for legacy records without an ID', () => {
    expect(resolveAdjutantDisplayTitle({ title: 'Legacy' }, titles)).toBe('Legacy');
    expect(
      resolveAdjutantDisplayTitle({ adjutantTitleId: undefined, title: 'Legacy' }, titles),
    ).toBe('Legacy');
  });
});
