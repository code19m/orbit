import { screen, waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Hint } from './Hint';
import { SegmentedControl } from './SegmentedControl';
import { Sheet } from './Sheet';

const TEXT = 'Orbit plays words in this accent first.';
const button = () => screen.getByRole('button', { name: 'About Accent' });
const bubble = () => screen.queryByRole('dialog', { name: 'About Accent' });

describe('Hint', () => {
  it('waits behind its button, which a screen reader hears with the text', () => {
    renderTest(() => <Hint about="Accent" text={TEXT} />);
    expect(bubble()).toBeNull();
    expect(screen.getByRole('button', { name: 'About Accent', description: TEXT })).toBeTruthy();
  });

  it('opens and closes from the keyboard, with focus on its button all the time', async () => {
    renderTest(() => <Hint about="Accent" text={TEXT} />);
    const user = userEvent.setup();

    await user.tab();
    await user.keyboard('{Enter}');
    expect(bubble()?.textContent).toBe(TEXT);
    expect(document.activeElement).toBe(button());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(bubble()).toBeNull());
    expect(document.activeElement).toBe(button());
  });

  it('gives focus back to its button when it closes after a press on the text', async () => {
    renderTest(() => <Hint about="Accent" text={TEXT} />);
    const user = userEvent.setup();

    await user.click(button());
    await user.click(screen.getByRole('dialog', { name: 'About Accent' }));
    expect(document.activeElement).toBe(bubble());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(bubble()).toBeNull());
    expect(document.activeElement).toBe(button());
  });

  it('closes on a press beside it', async () => {
    renderTest(() => (
      <>
        <Hint about="Accent" text={TEXT} />
        <p>Elsewhere</p>
      </>
    ));
    const user = userEvent.setup();

    await user.click(button());
    expect(bubble()).toBeTruthy();
    await user.click(screen.getByText('Elsewhere'));
    await waitFor(() => expect(bubble()).toBeNull());
  });

  it('names the control it explains without becoming part of its name', () => {
    renderTest(() => (
      <SegmentedControl
        label="Accent"
        hint={<Hint about="Accent" text={TEXT} />}
        options={[
          { value: 'us', label: 'US' },
          { value: 'uk', label: 'UK' },
        ]}
        value="us"
        onChange={() => {}}
      />
    ));
    expect(screen.getByRole('radiogroup', { name: 'Accent' })).toBeTruthy();
    expect(button()).toBeTruthy();
  });

  it('opens over a sheet, and closes before it', async () => {
    const [open, setOpen] = createSignal(true);
    renderTest(() => (
      <Sheet open={open()} onOpenChange={setOpen} title="Capture">
        <Hint about="Accent" text={TEXT} />
      </Sheet>
    ));
    const user = userEvent.setup();
    const sheet = await screen.findByRole('dialog', { name: 'Capture' });

    await user.click(within(sheet).getByRole('button', { name: 'About Accent' }));
    expect(bubble()?.textContent).toBe(TEXT);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(bubble()).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Capture' })).toBeTruthy();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
