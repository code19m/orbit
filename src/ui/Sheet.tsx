import { Dialog } from '@kobalte/core/dialog';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Show } from 'solid-js';
import { Icon } from './Icon';
import iconButtonStyles from './IconButton.module.css';
import styles from './Sheet.module.css';

/** Longest exit animation (panel close, 350 ms) plus slack. */
const EXIT_TIMEOUT_MS = 600;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Keep the title for screen readers but do not show it. */
  hideTitle?: boolean | undefined;
  description?: string | undefined;
  /** Sticky area under the scrolling body, for the main action or a composer. */
  footer?: JSX.Element | undefined;
  /** tall: fills most of a phone screen (chat). */
  size?: 'default' | 'tall' | undefined;
  /** Element to focus on open; defaults to the first focusable element. */
  onOpenAutoFocus?: ((event: Event) => void) | undefined;
  children: JSX.Element;
}

/** Exit animations still running. Looping ones (shimmer, skeleton) never finish; skip them. */
function finishingAnimations(element: HTMLElement): Promise<unknown>[] {
  return element
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
    .map((animation) => animation.finished.catch(() => undefined));
}

/**
 * A modal sheet: slides up from the bottom on phones, a centred dialog on wider screens.
 * Kobalte provides the focus trap, Escape, scroll lock and ARIA. Kobalte 2 removes its content
 * at once on close, so the sheet keeps it mounted until its exit animation has finished.
 * While it closes, the sheet is inert and focus is already back on the control that opened it.
 */
export function Sheet(props: SheetProps) {
  let content: HTMLElement | undefined;
  // Kobalte returns focus only to a Dialog.Trigger. A sheet is opened from anywhere, so it
  // remembers what had focus when it opened and returns focus there itself.
  let returnFocus: HTMLElement | null = null;
  // True from opening until the exit animation ends; keeps the content on the page meanwhile.
  const [mounted, setMounted] = createSignal(false, { ownedWrite: true });
  const present = () => props.open || mounted();

  createEffect(
    () => props.open,
    (open, wasOpen) => {
      if (open) {
        setMounted(true);
        const active = document.activeElement;
        // Reopened while closing: focus is still in the sheet; keep the first opener.
        if (
          active instanceof HTMLElement &&
          active !== document.body &&
          !content?.contains(active)
        ) {
          returnFocus = active;
        }
        return;
      }
      if (!wasOpen) return;
      queueMicrotask(() => {
        if (returnFocus?.isConnected) returnFocus.focus();
      });
      let cancelled = false;
      // Wait for the exit animations once the closed state is styled. Hidden tabs pause
      // animations, so a timeout caps the wait.
      const start = setTimeout(() => {
        Promise.race([
          Promise.all(content ? finishingAnimations(content) : []),
          wait(EXIT_TIMEOUT_MS),
        ]).then(() => {
          if (!cancelled) setMounted(false);
        });
      });
      return () => {
        cancelled = true;
        clearTimeout(start);
      };
    },
  );

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} forceMount={present()}>
      <Dialog.Portal>
        <Show when={present()}>
          {/* Kobalte gives the overlay an inline pointer-events: auto; while closing, clicks
              must reach the page again. */}
          <Dialog.Overlay
            class={styles.overlay}
            style={{ 'pointer-events': props.open ? 'auto' : 'none' }}
          />
          <div class={styles.positioner} inert={!props.open}>
            <Dialog.Content
              ref={(el: HTMLElement) => {
                content = el;
              }}
              class={[styles.content, props.size === 'tall' && styles.tall]}
              onOpenAutoFocus={(event) => props.onOpenAutoFocus?.(event)}
              onCloseAutoFocus={(event) => event.preventDefault()}
              // Kobalte blocks clicks on <body> while open, but when content stays mounted
              // after close it never unblocks them until unmount. The overlay already covers
              // the page while open and lets clicks through while closing.
              disableOutsidePointerEvents={false}
            >
              <span class={styles.handle} aria-hidden="true" />
              <header class={[styles.header, props.hideTitle && styles.headerHidden]}>
                <Dialog.Title class={[styles.title, props.hideTitle && 'visually-hidden']}>
                  {props.title}
                </Dialog.Title>
                <Dialog.CloseButton
                  class={[
                    iconButtonStyles.button,
                    iconButtonStyles.ghost,
                    iconButtonStyles.compact,
                  ]}
                  aria-label="Close"
                  title="Close"
                >
                  <Icon name="x" />
                </Dialog.CloseButton>
              </header>
              <Show when={props.description}>
                <Dialog.Description class={styles.description}>
                  {props.description}
                </Dialog.Description>
              </Show>
              <div class={styles.body}>{props.children}</div>
              <Show when={props.footer}>
                <footer class={styles.footer}>{props.footer}</footer>
              </Show>
            </Dialog.Content>
          </div>
        </Show>
      </Dialog.Portal>
    </Dialog>
  );
}
