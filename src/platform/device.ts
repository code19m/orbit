/** The kinds of device the review log tells apart (architecture.md §3, Review). */
export type DeviceKind = 'mobile' | 'desktop';

/** The part of `window` the check reads. Tests pass a fake. */
export interface DeviceWindow {
  matchMedia(query: string): { readonly matches: boolean };
}

/** A phone or a tablet, whose main pointer is a finger, is `mobile`; anything else `desktop`. */
export function deviceKind(win: DeviceWindow = window): DeviceKind {
  return win.matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop';
}
