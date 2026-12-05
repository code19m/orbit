import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { TextField } from './TextField';

describe('TextField', () => {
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

  it('turns off spelling marks when asked, in both forms', () => {
    renderTest(() => (
      <>
        <TextField label="Answer" value="" onChange={() => {}} spellcheck={false} />
        <TextField label="Sentence" value="" onChange={() => {}} spellcheck={false} multiline />
        <TextField label="Note" value="" onChange={() => {}} />
      </>
    ));

    for (const name of ['Answer', 'Sentence']) {
      expect(screen.getByRole('textbox', { name }).getAttribute('spellcheck')).toBe('false');
    }
    expect(screen.getByRole('textbox', { name: 'Note' }).hasAttribute('spellcheck')).toBe(false);
  });
});
