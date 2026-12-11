import type { AdjutantTitle, OutstandingAdjutantRestriction } from '../types';

/**
 * Display-title resolution for outstanding Adjutant restrictions.
 *
 * Outstanding records carry a title snapshot from assignment time. When an
 * Adjutant title is renamed, outstanding restrictions resolve to the NEW
 * name (by stable adjutantTitleId); deleted/unknown titles fall back to the
 * snapshot. Event records keep their own snapshot and are unaffected.
 */
export function resolveAdjutantDisplayTitle(
  outstanding: Pick<OutstandingAdjutantRestriction, 'adjutantTitleId' | 'title'>,
  titles: AdjutantTitle[],
): string {
  if (outstanding.adjutantTitleId) {
    const match = titles.find((t) => t.id === outstanding.adjutantTitleId);
    if (match) return match.title;
  }
  return outstanding.title;
}
