import { fireEvent, screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { TextField } from './TextField';

describe('TextField', () => {
  failOnStrictReads();

  it('reports typed text', async () => {
    const [value, setValue] = createSignal('');
    renderTest(() => <TextField label="Word" value={value()} onChange={setValue} />);

    await userEvent.type(screen.getByRole('textbox', { name: 'Word' }), 'regardless');
    expect(value()).toBe('regardless');
  });

  it('marks the field invalid and describes it with the error instead of the hint', () => {
    renderTest(() => (
      <TextField
        label="Word"
        value=""
        onChange={() => {}}
        description="One word or a short phrase."
        error="Write a word first."
      />
    ));

    const field = screen.getByRole('textbox', { name: 'Word' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBeTruthy();
    const describedBy = (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(describedBy).toContain('Write a word first.');
    expect(screen.queryByText('One word or a short phrase.')).toBeNull();
  });

  it('describes the field with its error while there is one, and with its hint after', async () => {
    const [value, setValue] = createSignal('word');
    renderTest(() => (
      <TextField
        label="Word"
        value={value()}
        onChange={setValue}
        description="One word or a short phrase."
        error={value() === '' ? 'Write a word first.' : undefined}
        announceError={false}
      />
    ));
    const field = screen.getByRole('textbox', { name: 'Word' });
    const description = () =>
      document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(description()).toBe('One word or a short phrase.');

    for (const typed of ['', 'w', '', 'word']) {
      fireEvent.input(field, { target: { value: typed } });
      flush();
      expect(field.getAttribute('aria-invalid')).toBe(typed === '' ? 'true' : null);
      expect(description()).toBe(
        typed === '' ? 'Write a word first.' : 'One word or a short phrase.',
      );
    }
  });

  it('turns off spelling marks and phone keyboard changes when asked, in both forms', () => {
    const off = { spellcheck: false, autocorrect: 'off', autocapitalize: 'none' } as const;
    renderTest(() => (
      <>
        <TextField label="Answer" value="" onChange={() => {}} {...off} />
        <TextField label="Sentence" value="" onChange={() => {}} {...off} multiline />
        <TextField label="Note" value="" onChange={() => {}} />
      </>
    ));

    for (const name of ['Answer', 'Sentence']) {
      const field = screen.getByRole('textbox', { name });
      expect(field.getAttribute('spellcheck')).toBe('false');
      expect(field.getAttribute('autocorrect')).toBe('off');
      expect(field.getAttribute('autocapitalize')).toBe('none');
    }
    const note = screen.getByRole('textbox', { name: 'Note' });
    for (const attribute of ['spellcheck', 'autocorrect', 'autocapitalize']) {
      expect(note.hasAttribute(attribute)).toBe(false);
    }
  });

  it.each([
    { announceError: undefined, alerts: 1 },
    // For checks run while typing: still described by the error, but not read out mid-word.
    { announceError: false, alerts: 0 },
  ])('announces its error unless told not to: $announceError', ({ announceError, alerts }) => {
    renderTest(() => (
      <TextField
        label="Word"
        value=""
        onChange={() => {}}
        error="Write a word first."
        announceError={announceError}
      />
    ));

    expect(screen.queryAllByRole('alert')).toHaveLength(alerts);
    const field = screen.getByRole('textbox', { name: 'Word' });
    const describedBy = field.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('Write a word first.');
  });
});
