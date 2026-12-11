/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdjutantPopup } from './StatsView';

afterEach(cleanup);

const items = [
  { id: 'o1', title: 'Pushups', count: 2, sourceItemType: 'habit' as const, sourceItemName: 'Run' },
];

function renderPopup(onAtone = vi.fn()) {
  render(
    <AdjutantPopup
      open
      onClose={vi.fn()}
      outstandingAdjutantRestrictions={items}
      privileges={1}
      onAtone={onAtone}
    />,
  );
  return onAtone;
}

describe('Adjutant atone confirmation', () => {
  it('Truth atones after the Morally prompt', () => {
    const onAtone = renderPopup();
    fireEvent.click(screen.getByText('Atone'));
    expect(screen.getByText("Morally It's a")).toBeTruthy();
    expect(onAtone).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Truth'));
    expect(onAtone).toHaveBeenCalledWith('o1');
    expect(screen.queryByText("Morally It's a")).toBeNull();
  });

  it('Lie closes the popup and does nothing', () => {
    const onAtone = renderPopup();
    fireEvent.click(screen.getByText('Atone'));
    expect(screen.getByText("Morally It's a")).toBeTruthy();

    fireEvent.click(screen.getByText('Lie'));
    expect(onAtone).not.toHaveBeenCalled();
    expect(screen.queryByText("Morally It's a")).toBeNull();
  });
});
