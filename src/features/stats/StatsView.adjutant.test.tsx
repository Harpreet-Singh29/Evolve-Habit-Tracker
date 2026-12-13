/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdjutantPopup, StatsView } from './StatsView';

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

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

describe('StatsView widget deep link', () => {
  it('opens the existing Adjutant popup when adjutant=1 is present', async () => {
    window.history.pushState({}, '', '/?tab=stats&adjutant=1');

    render(<StatsView />);

    expect(await screen.findByText('Outstanding Adjutant restrictions')).toBeTruthy();
    expect(screen.getByText('No outstanding Adjutant restrictions')).toBeTruthy();
    expect(window.location.search).toBe('?tab=stats');
  });

  it('opens the existing Adjutant popup on the widget open event', async () => {
    render(<StatsView />);
    expect(screen.queryByText('Outstanding Adjutant restrictions')).toBeNull();

    window.dispatchEvent(new Event('evolve:open-adjutant'));

    expect(await screen.findByText('Outstanding Adjutant restrictions')).toBeTruthy();
  });
});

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
