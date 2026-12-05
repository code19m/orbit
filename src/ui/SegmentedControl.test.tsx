import { fireEvent, screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { SegmentedControl } from './SegmentedControl';

describe('SegmentedControl', () => {
  failOnStrictReads();

  it('reports the chosen option and shows it as checked', async () => {
    const [accent, setAccent] = createSignal<'us' | 'uk'>('us');
    renderTest(() => (
      <SegmentedControl
        label="Accent"
        options={[
          { value: 'us', label: 'US' },
          { value: 'uk', label: 'UK' },
        ]}
        value={accent()}
        onChange={setAccent}
      />
    ));

    await userEvent.click(screen.getByRole('radio', { name: 'UK' }));

    expect(accent()).toBe('uk');
    expect((screen.getByRole('radio', { name: 'UK' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('radiogroup', { name: 'Accent' })).toBeTruthy();
  });

  it('places the indicator on the chosen option, sliding only to one the learner picked', async () => {
    const [accent, setAccent] = createSignal<'us' | 'uk'>('us');
    renderTest(() => (
      <SegmentedControl
        label="Accent"
        options={[
          { value: 'us', label: 'US' },
          { value: 'uk', label: 'UK' },
        ]}
        value={accent()}
        onChange={setAccent}
      />
    ));
    const group = screen.getByRole('radiogroup', { name: 'Accent' });
    // The stylesheet places the indicator from the chosen option's position among the segments,
    // and animates it only while the control is marked as moving.
    const track = group.querySelector('[role="presentation"]') as HTMLElement;
    const place = () => [
      track.style.getPropertyValue('--selected'),
      track.style.getPropertyValue('--segments'),
    ];
    const moving = () => group.hasAttribute('data-moving');

    // Placed when the page opens, or changed from elsewhere: no slide.
    expect(place()).toEqual(['0', '2']);
    expect(moving()).toBe(false);
    setAccent('uk');
    flush();
    expect(place()).toEqual(['1', '2']);
    expect(moving()).toBe(false);

    await userEvent.click(screen.getByRole('radio', { name: 'US' }));
    expect(place()).toEqual(['0', '2']);
    expect(moving()).toBe(true);

    const indicator = track.querySelector('[role="presentation"]');
    expect(indicator).not.toBeNull();
    fireEvent.transitionEnd(indicator as Element);
    flush();
    expect(moving()).toBe(false);
  });

  it('does not mark the control as moving with reduced motion, where nothing would clear it', async () => {
    const original = window.matchMedia;
    window.matchMedia = (query: string) => ({
      ...original(query),
      matches: query.includes('reduce'),
    });
    try {
      const [accent, setAccent] = createSignal<'us' | 'uk'>('us');
      renderTest(() => (
        <SegmentedControl
          label="Accent"
          options={[
            { value: 'us', label: 'US' },
            { value: 'uk', label: 'UK' },
          ]}
          value={accent()}
          onChange={setAccent}
        />
      ));

      await userEvent.click(screen.getByRole('radio', { name: 'UK' }));

      expect(accent()).toBe('uk');
      expect(screen.getByRole('radiogroup', { name: 'Accent' }).hasAttribute('data-moving')).toBe(
        false,
      );
    } finally {
      window.matchMedia = original;
    }
  });
});
