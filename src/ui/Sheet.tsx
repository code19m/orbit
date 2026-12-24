import { Dialog } from '@kobalte/core/dialog';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { Icon } from './Icon';
import iconButtonStyles from './IconButton.module.css';
import styles from './Sheet.module.css';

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
  /** tall: fills most of a phone screen (chat). wide: room for two columns on laptops. */
  size?: 'default' | 'tall' | 'wide' | undefined;
  /** Element to focus on open; defaults to the first focusable element. */
  onOpenAutoFocus?: ((event: Event) => void) | undefined;
  /**
   * The body holds only text, nothing to focus. The body then takes focus itself, so the
   * keyboard can scroll it when it is taller than the sheet.
   */
  textOnly?: boolean | undefined;
  children: JSX.Element;
}

/** Page parts that stay usable while a sheet is open: toasts and screen reader announcements. */
const ALWAYS_LIVE = '[data-kb-top-layer], [data-live-announcer]';

/** Body children made inert by open sheets, with how many open sheets hold each. */
const held = new Map<Element, number>();

/**
 * Makes every child of <body> inert except the sheet's own parts, and returns how to undo it.
 * A portal puts the overlay and the content in <body> side by side, so both are spared: an
 * inert overlay would let a click on the backdrop through to the page. Kobalte's focus trap
 * counts disabled buttons as focusable, so Tab can leave a sheet whose last button is
 * disabled; it only hides the page with aria-hidden. Inert takes the page out of reach.
 * Sheets can stack: a part stays inert until every sheet that made it inert has closed, and
 * a part that was inert for another reason is left alone. Only this function sets `inert` on
 * children of <body>; a sheet marks its own closing state on its content.
 */
function inertOutside(own: readonly Element[]): () => void {
  const mine: Element[] = [];
  for (const part of Array.from(document.body.children)) {
    const isOwn = own.some((element) => part.contains(element));
    if (isOwn || part.matches(ALWAYS_LIVE) || part.querySelector(ALWAYS_LIVE)) {
      continue;
    }
    const count = held.get(part);
    if (count === undefined) {
      if (part.hasAttribute('inert')) continue;
      part.setAttribute('inert', '');
    }
    held.set(part, (count ?? 0) + 1);
    mine.push(part);
  }
  return () => {
    for (const part of mine) {
      const count = (held.get(part) ?? 1) - 1;
      if (count > 0) {
        held.set(part, count);
      } else {
        held.delete(part);
        part.removeAttribute('inert');
      }
    }
  };
}

/**
 * The longest motion token, `--duration-very-slow`, in milliseconds: no exit animation should
 * run longer. Unreadable, as without the tokens, it is 0: the exit animations take their
 * durations from the tokens, so there is no motion to wait for.
 */
function longestMotionMs(): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue('--duration-very-slow')
    .trim();
  const match = /^(\d*\.?\d+)(ms|s)$/.exec(value);
  if (!match) return 0;
  return Number(match[1]) * (match[2] === 's' ? 1000 : 1);
}

/**
 * Waits for the exit animations still running. Looping ones (shimmer, skeleton) never finish;
 * they are skipped. Hidden tabs pause animations, so the wait also ends once the longest of
 * them would have finished, and never later than the longest motion token: a longer animation
 * must not keep a closed sheet, and Kobalte's scroll lock, on the page. Durations come from
 * the motion tokens, so nothing here repeats one.
 */
function exitAnimationsEnd(element: HTMLElement): Promise<unknown> {
  const exits = element
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
  if (exits.length === 0) return Promise.resolve();
  const left = (animation: Animation) => {
    const end = animation.effect?.getComputedTiming().endTime;
    const now = animation.currentTime;
    return (typeof end === 'number' ? end : 0) - (typeof now === 'number' ? now : 0);
  };
  return Promise.race([
    Promise.all(exits.map((animation) => animation.finished.catch(() => undefined))),
    wait(Math.min(longestMotionMs(), Math.max(0, ...exits.map(left)))),
  ]);
}

/**
 * A modal sheet: slides up from the bottom on phones, a centred dialog on wider screens.
 * Kobalte provides the focus trap, Escape, scroll lock and ARIA; while the sheet is open, the
 * rest of the page is inert as well. Kobalte 2 removes its content at once on close, so the
 * sheet keeps it mounted until its exit animation has finished. While it closes, the sheet is
 * inert and focus is already back on the control that opened it.
 */
export function Sheet(props: SheetProps) {
  // A body with only text takes focus so the keyboard can scroll it. As a region named by the
  // title, a screen reader says what it is when Tab lands there.
  const textBody = () =>
    props.textOnly ? { tabindex: 0, role: 'region' as const, 'aria-label': props.title } : {};
  let content: HTMLElement | undefined;
  let overlay: HTMLElement | undefined;
  // Kobalte returns focus only to a Dialog.Trigger. A sheet is opened from anywhere, so it
  // remembers what had focus when it opened and returns focus there itself.
  let returnFocus: HTMLElement | null = null;
  // Whether the sheet is open, changed only when it changes. A screen often works `open` out
  // from other state, so it can be computed as false again while the sheet closes; the close
  // effect would then run again and cancel the removal its first run started.
  const isOpen = createMemo(() => props.open);
  // True from opening until the exit animation ends; keeps the content on the page meanwhile.
  const [mounted, setMounted] = createSignal(false, { ownedWrite: true });
  const present = () => isOpen() || mounted();
  // The content element while mounted. It mounts after the sheet opens.
  const [shown, setShown] = createSignal<HTMLElement | undefined>(undefined, { ownedWrite: true });

  createEffect(
    () => isOpen(),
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
      // Wait for the exit animations once the closed state is styled.
      const start = setTimeout(() => {
        (content ? exitAnimationsEnd(content) : Promise.resolve()).then(() => {
          if (cancelled) return;
          setMounted(false);
          setShown(undefined);
        });
      });
      return () => {
        cancelled = true;
        clearTimeout(start);
      };
    },
  );

  // The page turns inert once the content is there. Undone when the sheet closes, before focus
  // returns to the page, or when the sheet unmounts.
  createEffect(
    () => (isOpen() ? shown() : undefined),
    (element) => (element ? inertOutside(overlay ? [overlay, element] : [element]) : undefined),
  );

  return (
    <Dialog open={isOpen()} onOpenChange={props.onOpenChange} forceMount={present()}>
      <Dialog.Portal>
        <Show when={present()}>
          {/* Kobalte gives the overlay an inline pointer-events: auto; while closing, clicks
              must reach the page again. */}
          <Dialog.Overlay
            ref={(el: HTMLElement) => {
              overlay = el;
            }}
            class={styles.overlay}
            style={{ 'pointer-events': isOpen() ? 'auto' : 'none' }}
          />
          {/* The positioner lets the pointer through; the content takes it while open. */}
          <div class={styles.positioner}>
            <Dialog.Content
              ref={(el: HTMLElement) => {
                content = el;
                setShown(el);
              }}
              inert={!isOpen()}
              class={[styles.content, styles[props.size ?? 'default']]}
              // The focus trap moves focus inside two animation frames after the sheet opens
              // (Kobalte's Dialog uses @solid-primitives/focus, which waits for `afterPaint`),
              // and does so even when the sheet has closed by then. A closed sheet takes no
              // focus, and the screen is not asked where to put it: focus is back on the opener.
              onOpenAutoFocus={(event) => {
                if (isOpen()) props.onOpenAutoFocus?.(event);
                else event.preventDefault();
              }}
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
              <div class={styles.body} {...textBody()}>
                {props.children}
              </div>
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
