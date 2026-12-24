import { screen, within } from '@testing-library/dom';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Panel } from './Panel';
import { Stat, Stats } from './Stats';

describe('Panel', () => {
  it('is a region named by its title, also when the title is hidden', () => {
    renderTest(() => (
      <>
        <Panel title="Practice" action={<a href="#inbox">Open Inbox</a>}>
          Ready
        </Panel>
        <Panel title="Level and topics" hideTitle>
          Master
        </Panel>
      </>
    ));
    const practice = screen.getByRole('region', { name: 'Practice' });
    expect(within(practice).getByRole('heading', { level: 2 }).textContent).toBe('Practice');
    expect(within(practice).getByRole('link', { name: 'Open Inbox' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Level and topics' })).toBeTruthy();
  });
});

describe('Stats', () => {
  it('reads each label before its number and unit', () => {
    renderTest(() => (
      <Stats>
        <Stat label="Due" value={7} />
        <Stat label="Time" value="<1" unit="min" />
      </Stats>
    ));
    const stats = Array.from(document.querySelectorAll('dl > div'), (stat) =>
      Array.from(stat.children, (part) => `${part.tagName} ${part.textContent}`),
    );
    expect(stats).toEqual([
      ['DT Due', 'DD 7'],
      ['DT Time', 'DD <1 min'],
    ]);
  });
});
