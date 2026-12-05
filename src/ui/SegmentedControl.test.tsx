import { fireEvent, screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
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

  // With reduced motion there is no slide; from no chosen option the indicator is drawn in
  // place. Either way no transition event would clear the mark.
  it.each([
    { when: 'with reduced motion', reduce: true, start: 'us' },
    { when: 'from no chosen option', reduce: false, start: 'none' },
  ])('does not mark the control as moving $when', async ({ reduce, start }) => {
    const original = window.matchMedia;
    window.matchMedia = (query: string) => ({
      ...original(query),
      matches: reduce && query.includes('reduce'),
    });
    try {
      const [accent, setAccent] = createSignal(start as 'us' | 'uk');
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
      const group = screen.getByRole('radiogroup', { name: 'Accent' });
      expect(group.querySelector('[role="presentation"] > [role="presentation"]')).not.toBeNull();
      expect(group.hasAttribute('data-moving')).toBe(false);
    } finally {
      window.matchMedia = original;
    }
  });

  it('keeps its value when its form is reset', () => {
    const onChange = vi.fn();
    renderTest(() => (
      <form aria-label="Preferences">
        <SegmentedControl
          label="Accent"
          options={[
            { value: 'us', label: 'US' },
            { value: 'uk', label: 'UK' },
          ]}
          value="uk"
          onChange={onChange}
        />
      </form>
    ));

    (screen.getByRole('form', { name: 'Preferences' }) as HTMLFormElement).reset();
    flush();

    expect(onChange).not.toHaveBeenCalled();
    expect((screen.getByRole('radio', { name: 'UK' }) as HTMLInputElement).checked).toBe(true);
  });
});
