import type { ItemKind } from '~/domain/model';
import { Tile, type TileProps } from '~/ui';
import { KIND_ICONS, KIND_LABELS } from './kinds';

export interface KindTileProps extends Omit<TileProps, 'icon'> {
  kind: ItemKind;
}

/** An item's kind as an icon at the start of its row. Screen readers hear its name. */
export function KindTile(props: KindTileProps) {
  return (
    <>
      <Tile icon={KIND_ICONS[props.kind]} tone={props.tone} busy={props.busy} />
      <span class="visually-hidden">{KIND_LABELS[props.kind]}</span>
    </>
  );
}
