import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EngineError, type EngineFile, startEngine } from './engine';

/**
 * The real engine, without a model: those are 35 MB each. tests/e2e/voice.spec.ts speaks to it
 * with one.
 */
const start = async (name: string) =>
  startEngine(await WebAssembly.compile(readFileSync(`engine/dist/${name}.wasm`)));

const file = (content: string, bytes = content.length): EngineFile => ({
  bytes,
  pieces: (async function* () {
    yield new TextEncoder().encode(content.slice(0, 3));
    yield new TextEncoder().encode(content.slice(3));
  })(),
});
const words = new TextEncoder().encode('about\nweather\n');

describe.each(['engine', 'engine-relaxed'])('%s.wasm', (name) => {
  it('says why it cannot load a damaged model', async () => {
    const engine = await start(name);
    const failed = engine.load(file('no model'), file('no detector'), words);
    await expect(failed).rejects.toBeInstanceOf(EngineError);
    await expect(failed).rejects.toThrow(/\w/);
    // It still works for the next one.
    await expect(engine.load(file('x'.repeat(100)), file('y'), words)).rejects.toThrow(/\w/);
  });

  it.each([
    ['too long', file('no model', 5)],
    ['too short', file('no model', 9)],
  ])('refuses a file that is %s', async (problem, damaged) => {
    const engine = await start(name);
    await expect(engine.load(file('no model'), damaged, words)).rejects.toEqual(
      new EngineError(`The file is ${problem}`),
    );
  });
});
