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

/**
 * A modal sheet: slides up from the bottom on phones, a centred dialog on wider screens.
 * Kobalte provides focus trap, Escape, scroll lock and ARIA. Kobalte 2 unmounts its content
 * at once on close, so the sheet keeps it mounted until its exit animation has finished.
 */
export function Sheet(props: SheetProps) {
  let content: HTMLElement | undefined;
  // Kobalte returns focus after two animation frames. Frames pause in a hidden tab, and then
  // focus falls to <body> when the content unmounts, so the sheet keeps its own fallback.
  let returnFocus: HTMLElement | null = null;
  const [mounted, setMounted] = createSignal(false, { ownedWrite: true });

  createEffect(
    () => props.open,
    (open) => {
      if (open) {
        const active = document.activeElement;
        returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
        setMounted(true);
        return;
      }
      let cancelled = false;
      const unmount = () => {
        if (cancelled) return;
        setMounted(false);
        queueMicrotask(() => {
          const lost = !document.activeElement || document.activeElement === document.body;
          if (lost && returnFocus?.isConnected) returnFocus.focus();
        });
      };
      // After the closed state is applied (getAnimations flushes styles), wait for the exit
      // animations. A hidden tab pauses animations, so a timeout caps the wait.
      const start = setTimeout(() => {
        const finished = content
          ?.getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined));
        Promise.race([Promise.all(finished ?? []), wait(EXIT_TIMEOUT_MS)]).then(unmount);
      });
      return () => {
        cancelled = true;
        clearTimeout(start);
      };
    },
  );

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} forceMount={mounted()}>
      <Dialog.Portal>
        <Show when={mounted()}>
          <Dialog.Overlay class={styles.overlay} />
          <div class={styles.positioner}>
            <Dialog.Content
              ref={(el: HTMLElement) => {
                content = el;
              }}
              class={[styles.content, props.size === 'tall' && styles.tall]}
              onOpenAutoFocus={(event) => props.onOpenAutoFocus?.(event)}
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
