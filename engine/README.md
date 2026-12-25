# The speech engine

Turns speech into text in the browser, for Orbit's voice input ([ADR 0021](../docs/decisions/0021-voice-input-on-the-device.md)). It is [TinyASR](https://github.com/dkaraush/tinyasr), Telegram's speech recognition, compiled to WebAssembly. How Orbit uses it: [architecture.md §8](../docs/architecture.md#8-platform-features).

The built files are in `dist/`, so nobody needs this folder to work on Orbit.

| File | What it is |
|---|---|
| `dist/engine-relaxed.wasm` | The engine, for browsers with relaxed SIMD |
| `dist/engine.wasm` | The same for browsers without it. A little slower, and now and then it writes another word |
| `dist/words.txt` | The English words the engine leans on |
| `src/lib.rs` | The few calls that `src/platform/speech-input/engine.ts` makes |
| `tinyasr.patch` | What Orbit changes in TinyASR |
| `build.sh` | Builds the two engines. It names the commit of TinyASR |
| `words.mjs` | Writes the word list |
| `LICENSE.txt` | The licences. They ship with the app, and Settings shows them |

The speech models are not here. The browser downloads them (`src/platform/speech-input/models.ts`).

## Build

```bash
./build.sh       # needs git and rustup; about a minute
node words.mjs   # needs npm and tar
```

Both write the same bytes on every machine, so a change of `dist/` shows that something in it changed. (`words.mjs` takes the names of countries and languages from Node, so another version of Node may add a few.)

## What the patch changes

What it writes:

- **A word list** (`src/words.rs`). A word in the letters a to z that is not on the list costs something in the search, so the engine writes "afford" rather than "aford". Where a model hears English beside Uzbek, Uzbek words in those letters are looked up too. The cost is low enough that they stay as they are.
- **How sure it is** (`Word.lp`): what the model gave the words, without what the list took away. Orbit compares it when several models hear the same words.
- **No words lost to silence.** The model often takes a word said alone for silence. So silence must be clearly likelier before the engine writes nothing.
- **No words from silence.** The end of the audio is not read again when only silence came since the last time. The model writes words like "Xöp" for it.
- **Less quiet before the first word:** 0.7 seconds of it at most, not 1. With more, single words come out wrong more often.

While someone speaks, the engine reads the last seconds again and again, as later words tell more about the ones before (`src/session.rs`):

- **A second look.** When the model reads two sentences in different languages at once, it can leave one of them out. Speech of 0.8 seconds or more that no word was written for is read once more, alone. A long "uhh" looks the same, and the model guesses "Ha, ha." or "Come on." for it. So what is less likely than silence there counts only when it has 16 letters or more, or when a word was heard there before. The second looks after one reading hear at most twice what it heard.
- **A second language mode** (`Session::set_also`). The mode of one language writes nothing for other languages, and it can take a strong accent for one: of an English sentence with an Uzbek accent, only the last word was left. What the first mode writes nothing for, or only a guess, the second one hears.
- **Words stay.** Two readings in a row that wrote the same word are enough to keep it when the next one leaves out the start.
- **It lets go at the end of a sentence**, not in the middle of one: 1.5 seconds after it, when two readings agree on it, or one on a device that needs more than 5 seconds to the next. After 20 seconds any end of a sentence will do, or else the longest pause. When nothing was written for the last 8 seconds, all but the last 4 are over.
- **It cuts in the pause.** The model often writes a full stop only when the next word begins. Half-way between the full stop and that word, the cut was inside the word, and now and then the sentence after it was lost.
- **It catches up.** After each reading the engine waits for up to twice as much new speech as the reading took, so a slow device reads less often. Each one also hears what was said since the last, so without a limit they grew longer and longer. Now it waits for 10 seconds at most. A device that needs more than about 0.6 seconds for a second of speech falls behind all the same. It hears as well as a fast one, but the last words come later the longer someone spoke.
- **Chinese and Japanese** have no spaces, so each character counts as a word. Otherwise nothing was over before the speaker was, and three minutes of speech were read again and again as a whole. The Japanese model file also does not say that a sentence ends with "。", so each one ended with "。.".
- **How long it has been quiet** (`Session::quiet`), so that Orbit can stop by itself.

## Update TinyASR

1. Put the new commit into `build.sh`, and adapt `tinyasr.patch` until it applies and TinyASR's own tests pass with it (`cargo test` in `target/tinyasr`).
2. If the models changed, put their new addresses, sizes and hashes into `models.ts`. Learners then download them again.
3. Build, and run `pnpm test:e2e tests/e2e/voice.spec.ts`, which speaks to the real model.
4. Compare what it hears before and after, with recordings of single words and of sentences in each language. A change that helps one can harm another.

## Licence

This folder is under the GNU General Public License, version 3 or later, as TinyASR and its models are. The rest of Orbit is under MIT, which may be combined with it. The app that contains both is under the GPL as a whole. So whoever gives others a copy of it, changed or not, must offer them its source too. A website that runs it gives a copy to every visitor. `LICENSE.txt` says where the source is: change the addresses there when it is another one.
