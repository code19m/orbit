/**
 * Runs on the audio thread, and hands over what the microphone hears. Only the browser imports
 * this file, as an audio worklet (microphone.ts).
 */

// TypeScript's DOM types leave out what exists on the audio thread only.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Samples per message: 43 ms at 48 kHz. The audio thread itself works in steps of 3 ms. */
const CHUNK = 2048;

class MicrophoneProcessor extends AudioWorkletProcessor {
  #chunk = new Float32Array(CHUNK);
  #filled = 0;

  process([input]: readonly (readonly Float32Array[])[]): boolean {
    for (const sample of input?.[0] ?? []) {
      this.#chunk[this.#filled] = sample;
      this.#filled += 1;
      if (this.#filled < CHUNK) continue;
      this.port.postMessage(this.#chunk, [this.#chunk.buffer]);
      this.#chunk = new Float32Array(CHUNK);
      this.#filled = 0;
    }
    return true;
  }
}

registerProcessor('orbit-microphone', MicrophoneProcessor);
