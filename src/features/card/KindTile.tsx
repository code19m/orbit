import type { ItemKind } from '~/domain/model';
import { Tile } from '~/ui';
import { KIND_ICONS, KIND_LABELS } from './kinds';

/** An item's kind as an icon at the start of its row. Screen readers hear its name. */
export function KindTile(props: { kind: ItemKind; tone?: 'quiet' | 'accent' | undefined }) {
  return (
    <>
      <Tile icon={KIND_ICONS[props.kind]} tone={props.tone} />
      <span class="visually-hidden">{KIND_LABELS[props.kind]}</span>
    </>
  );
}
