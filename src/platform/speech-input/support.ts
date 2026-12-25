/**
 * What the speech engine needs of WebAssembly. Each check is the smallest module that uses the
 * feature: `() => i8x16.popcnt(i8x16.splat(0))`, and `i8x16.relaxed_swizzle` of two splats.
 */
const MODULE = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10];
const SIMD = [...MODULE, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
const RELAXED_SIMD = [
  ...MODULE,
  ...[15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11],
];

const runs = (module: readonly number[]) => WebAssembly.validate(Uint8Array.from(module));

/** Whether the faster build of the engine runs here. */
export const hasRelaxedSimd = () => runs(RELAXED_SIMD);

/** Whether this browser has all that voice input takes. */
export function isVoiceSupported(win: typeof globalThis = globalThis): boolean {
  return (
    typeof win.navigator?.mediaDevices?.getUserMedia === 'function' &&
    'AudioWorkletNode' in win &&
    'caches' in win &&
    'DecompressionStream' in win &&
    // Safari got this one last, a year after the rest.
    typeof win.AbortSignal?.any === 'function' &&
    'WebAssembly' in win &&
    runs(SIMD)
  );
}
