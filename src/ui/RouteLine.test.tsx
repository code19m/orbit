import { screen } from '@testing-library/dom';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { RouteLine } from './RouteLine';
import styles from './RouteLine.module.css';

function setup(total: number, start: number) {
  const [done, setDone] = createSignal(start);
  renderTest(() => (
    <RouteLine total={total} done={done()} current label={`Card ${done() + 1} of ${total}`} />
  ));
  const line = () => screen.getByRole('img');
  return {
    /** The stops in the order they are drawn, each by its state. */
    stops: () =>
      [...line().querySelectorAll(`.${styles.stop}`)].map((stop) =>
        ['passed', 'current', 'ahead'].find((state) =>
          stop.classList.contains(styles[state] as string),
        ),
      ),
    line,
    move: (next: number) => {
      setDone(next);
      flush();
    },
  };
}

describe('RouteLine', () => {
  it('draws a stop for each card, and says where the session is', () => {
    const { stops, line, move } = setup(4, 1);
    expect(line().getAttribute('aria-label')).toBe('Card 2 of 4');
    expect(stops()).toEqual(['passed', 'current', 'ahead', 'ahead']);

    move(3);
    expect(line().getAttribute('aria-label')).toBe('Card 4 of 4');
    expect(stops()).toEqual(['passed', 'passed', 'passed', 'current']);
  });

  it('draws only the ends and the current stop of a long line, where dots would touch', () => {
    const { stops, move } = setup(120, 0);
    expect(stops()).toEqual(['current', 'ahead']);

    move(45);
    expect(stops()).toEqual(['passed', 'ahead', 'current']);

    move(119);
    expect(stops()).toEqual(['passed', 'current']);
  });
});
