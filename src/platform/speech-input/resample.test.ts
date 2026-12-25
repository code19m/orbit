import { describe, expect, it } from 'vitest';
import { createResampler } from './resample';

const wave = (pitch: number, rate: number, seconds = 0.5) =>
  Float32Array.from({ length: rate * seconds }, (_, i) =>
    Math.sin((2 * Math.PI * pitch * i) / rate),
  );

/** Resamples in chunks as a microphone gives them. */
function resample(input: Float32Array<ArrayBuffer>, from: number, to: number, size = 2048) {
  const next = createResampler(from, to);
  const output: number[] = [];
  for (let i = 0; i < input.length; i += size) output.push(...next(input.slice(i, i + size)));
  return output;
}

const loudest = (samples: readonly number[]) =>
  samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

describe('createResampler', () => {
  it.each([48_000, 44_100, 24_000, 96_000, 8_000])('keeps speech as it was, from %i Hz', (from) => {
    const output = resample(wave(440, from), from, 16_000);
    const expected = wave(440, 16_000);
    expect(output.length).toBeGreaterThan(expected.length - 40);
    expect(output.length).toBeLessThanOrEqual(expected.length);
    // The start is still half silence.
    const error = output.slice(40).map((sample, i) => sample - (expected[i + 40] as number));
    expect(loudest(error)).toBeLessThan(0.01);
  });

  it('leaves out what the new rate cannot hold', () => {
    expect(loudest(resample(wave(10_000, 48_000), 48_000, 16_000).slice(40))).toBeLessThan(0.01);
  });

  it('gives the same samples however the audio is cut', () => {
    const input = wave(300, 44_100);
    expect(resample(input, 44_100, 16_000, 100)).toEqual(resample(input, 44_100, 16_000, 5000));
  });

  it('hands on audio that has the right rate', () => {
    const chunk = wave(440, 16_000);
    expect(createResampler(16_000, 16_000)(chunk)).toBe(chunk);
  });
});
