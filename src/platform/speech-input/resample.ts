/** How many waves of the highest pitch kept the filter looks at, to each side of a sample. */
const REACH = 16;
/** Part of the new rate's range that is kept in full. The rest is where the filter fades out. */
const KEPT = 0.92;

const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/**
 * Turns audio from one sample rate into another, chunk by chunk, with a windowed sinc filter:
 * pitches that the new rate cannot hold are left out, where they would come back as noise.
 *
 * Browsers can do this themselves, but not all of them for a microphone, and Bluetooth headsets
 * have rates of their own.
 */
export function createResampler(
  from: number,
  to: number,
): (chunk: Float32Array<ArrayBuffer>) => Float32Array<ArrayBuffer> {
  if (from === to) return (chunk) => chunk;
  // The samples of the new rate lie at `up` different places between two of the old.
  const common = divisor(from, to);
  const up = to / common;
  const down = from / common;
  const pitch = Math.min(1, to / from) * KEPT;
  const half = Math.ceil(REACH / pitch);
  const filters = Array.from({ length: up }, (_, place) => {
    const filter = Float32Array.from({ length: 2 * half }, (_, i) => {
      const x = i + 1 - half - place / up;
      return sinc(pitch * x) * Math.cos((Math.PI * x) / (2 * half)) ** 2;
    });
    const sum = filter.reduce((total, weight) => total + weight, 0);
    return filter.map((weight) => weight / sum);
  });

  /** The end of what came before, which the next samples still need. */
  let held: Float32Array = new Float32Array(half - 1);
  /** Where the next sample's filter starts in `held`, in steps of 1/up of a sample. */
  let at = 0;
  return (chunk) => {
    const input = new Float32Array(held.length + chunk.length);
    input.set(held);
    input.set(chunk, held.length);
    const last = (input.length - 2 * half) * up;
    const output = new Float32Array(at > last ? 0 : Math.floor((last - at) / down) + 1);
    for (let n = 0; n < output.length; n += 1) {
      const start = Math.floor(at / up);
      const filter = filters[at % up] as Float32Array;
      let sum = 0;
      for (let i = 0; i < filter.length; i += 1) {
        sum += (filter[i] as number) * (input[start + i] as number);
      }
      output[n] = sum;
      at += down;
    }
    const used = Math.min(Math.floor(at / up), input.length);
    held = input.subarray(used);
    at -= used * up;
    return output;
  };
}
