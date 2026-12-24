import { useLocation, useRouteMatches } from '@solidjs/router';
import { Dynamic, type JSX } from '@solidjs/web';
import { type Accessor, createEffect, createMemo, For, Loading, Show } from 'solid-js';
import type { Account } from '~/data/auth';
import { Logo } from '~/features/auth';
import { commandKey } from '~/platform';
import { Badge, Icon, IconButton, type IconName, Kbd } from '~/ui';
import styles from './Frame.module.css';

interface Section {
  href: string;
  label: string;
  icon: IconName;
}

/** The four destinations: a tab bar on phones, a rail or a sidebar on the left on wider screens. */
const SECTIONS: readonly Section[] = [
  { href: '/', label: 'Today', icon: 'home' },
  { href: '/inbox', label: 'Inbox', icon: 'inbox' },
  { href: '/library', label: 'Library', icon: 'library' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
];

/** Practice is a focus screen: no header, tab bar or sidebar (screens.md §2). */
export const isFocusScreen = (pathname: string): boolean => pathname === '/practice';

/** The title and back link for a screen's path. Detail screens go back to their list. */
function placeOf(pathname: string): { title: string; back: string | null } {
  const [, first = '', second] = pathname.split('/');
  const section = SECTIONS.find((candidate) => candidate.href === `/${first}`);
  if (first === 'capture') return { title: 'Capture', back: null };
  if (!section) return { title: 'Orbit', back: null };
  return { title: section.label, back: second ? section.href : null };
}

export interface FrameProps {
  /** Items ready to check, for the Inbox badge. It may wait for data; the frame does not. */
  inboxCount?: Accessor<number> | undefined;
  account?: Account | undefined;
  /** Opens the capture sheet; the Capture buttons are hidden without it. */
  onCapture?: (() => void) | undefined;
  /** Notices under the header, such as "No connection". */
  banners?: JSX.Element | undefined;
  children: JSX.Element;
}

/**
 * The app's frame (screens.md §2): a navy header and tab bar on phones, and from tablets up a
 * navy rail or sidebar on the left. The page title is the header's heading; next to the rail or
 * the sidebar it sits above the content instead.
 */
export function Frame(props: FrameProps) {
  const location = useLocation();
  const matches = useRouteMatches();
  // An address with no screen (routes.ts): the page has its own h1, "This page does not exist.",
  // and the header shows only the app's name, with no way back to a section.
  const notFound = createMemo(() => matches().some((match) => match.route.info?.notFound));
  const place = createMemo(() =>
    notFound() ? { title: 'Orbit', back: null } : placeOf(location.pathname),
  );
  const focus = () => isFocusScreen(location.pathname);

  let main: HTMLElement | undefined;
  // The router only scrolls on navigation: focus moves to the new screen's content, so a
  // keyboard or screen reader user starts there, not on the link they used.
  createEffect(
    () => location.pathname,
    (pathname, previous) => {
      if (previous !== undefined && pathname !== previous) main?.focus({ preventScroll: true });
    },
  );
  // The router handles every same-page link with only a scroll; a skip link must move focus.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    main?.focus();
  };

  const inboxLabel = (count: number) =>
    count === 1 ? '1 card ready to check' : `${count} cards ready to check`;

  const links = (variant: 'tab' | 'side') => (
    <ul class={variant === 'tab' ? styles.tabs : styles.sideLinks}>
      <For each={SECTIONS}>
        {(section) => (
          <li>
            <a href={section.href} class={variant === 'tab' ? styles.tab : styles.sideLink}>
              <span class={styles.linkIcon}>
                <Icon name={section.icon} />
                <Show when={section.href === '/inbox' && props.inboxCount}>
                  {(count) => (
                    <Loading>
                      <Badge count={count()()} label={inboxLabel(count()())} class={styles.badge} />
                    </Loading>
                  )}
                </Show>
              </span>
              <span class={styles.linkLabel}>{section.label}</span>
            </a>
          </li>
        )}
      </For>
    </ul>
  );

  return (
    <div class={[styles.frame, focus() && styles.focus]}>
      {/* biome-ignore lint/a11y/useValidAnchor: a skip link is page navigation; the handler adds the focus move the router leaves out. */}
      <a class={styles.skip} href="#main" onClick={skip}>
        Skip to content
      </a>
      <Show when={!focus()}>
        <nav class={styles.sidebar} aria-label="Main">
          <a class={styles.brand} href="/">
            <Logo class={styles.logo} />
            <span class={styles.brandName}>Orbit</span>
          </a>
          <Show when={props.onCapture}>
            {(capture) => (
              <button
                type="button"
                class={styles.sideCapture}
                title="Capture"
                onClick={() => capture()()}
              >
                <Icon name="plus" />
                <span class={styles.linkLabel}>Capture</span>
                <Kbd class={styles.key}>{commandKey() === '⌘' ? '⌘K' : 'Ctrl K'}</Kbd>
              </button>
            )}
          </Show>
          {links('side')}
          <Show when={props.account}>
            {(account) => (
              <div class={styles.account}>
                <span class={styles.avatar} aria-hidden="true">
                  {initial(account())}
                </span>
                <span class={styles.accountText}>
                  <span class={styles.accountName}>{account().name ?? 'Signed in'}</span>
                  <Show when={account().email}>
                    {(email) => <span class={styles.accountEmail}>{email()}</span>}
                  </Show>
                </span>
              </div>
            )}
          </Show>
        </nav>
      </Show>

      <div class={styles.column}>
        <Show when={!focus()}>
          <header class={styles.header}>
            <Show when={place().back}>
              {(href) => (
                <a class={styles.back} href={href()} aria-label={`Back to ${place().title}`}>
                  <Icon name="arrow-left" />
                </a>
              )}
            </Show>
            <Dynamic component={notFound() ? 'p' : 'h1'} class={styles.title}>
              {place().title}
            </Dynamic>
            <Show when={props.onCapture}>
              {(capture) => (
                <IconButton
                  icon="plus"
                  label="Capture"
                  variant="shell"
                  class={styles.headerCapture}
                  onClick={() => capture()()}
                />
              )}
            </Show>
          </header>
        </Show>
        <div class={styles.banners}>{props.banners}</div>
        <main ref={main} id="main" class={styles.main} tabindex={-1}>
          {props.children}
        </main>
      </div>

      <Show when={!focus()}>
        <nav class={styles.tabbar} aria-label="Main">
          {links('tab')}
        </nav>
      </Show>
    </div>
  );
}

function initial(account: Account): string {
  // By code point, so a name that starts with an emoji or a rare script is not split.
  const [first] = (account.name ?? account.email ?? '').trim();
  return first?.toUpperCase() ?? '·';
}
