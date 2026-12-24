import { useLocation } from '@solidjs/router';
import { Show } from 'solid-js';
import { type Connection, reloadApp } from '~/platform';
import { Banner, Button } from '~/ui';
import type { Saves } from './saves';
import type { UpdateState } from './update';

export interface NoticesProps {
  update?: UpdateState | undefined;
  connection: Connection;
  /** The learner's changes on their way to the server. None before the account is known. */
  saves?: Pick<Saves, 'unsaved' | 'failing'> | undefined;
}

/**
 * The notices under the header (screens.md §2): a new version, which never interrupts practice,
 * and what keeps the learner's changes from being saved. When waiting may not be enough, it
 * offers to load the app again: what waits is kept on the device.
 */
export function Notices(props: NoticesProps) {
  const location = useLocation();
  const unsaved = () => props.saves?.unsaved() ?? 0;
  const changes = () => `${unsaved()} ${unsaved() === 1 ? 'change' : 'changes'}`;
  return (
    <>
      <Show when={props.update?.ready() && location.pathname !== '/practice'}>
        <Banner icon="refresh" action={<Reload onClick={() => props.update?.apply()} />}>
          A new version of Orbit is ready.
        </Banner>
      </Show>
      <Show when={!props.connection.online()}>
        <Banner
          icon="wifi-off"
          value={unsaved() > 0 ? `${changes()} to save` : undefined}
          action={props.connection.stuck() ? <Reload onClick={reloadApp} /> : undefined}
        >
          No connection
        </Banner>
      </Show>
      <Show when={props.connection.online() && props.saves?.failing()}>
        <Banner icon="alert" value={changes()} action={<Reload onClick={reloadApp} />}>
          Cannot save right now
        </Banner>
      </Show>
    </>
  );
}

function Reload(props: { onClick: () => void }) {
  return (
    <Button size="small" variant="secondary" onClick={() => props.onClick()}>
      Reload
    </Button>
  );
}
