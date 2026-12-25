//! TinyASR for Orbit: the few calls that src/platform/speech-input/engine.ts makes, instead of the library's whole C API.
//!
//! JavaScript fills buffers from [`alloc`] (audio as 16 kHz mono f32, model files, a mode's name) and reads the text of
//! the last call at [`text_ptr`], [`text_len`]. Everything runs on the thread that calls, a Web Worker.

use std::cell::RefCell;

use tinyasr::{Event, Files, Models, Options, Session, Transcription, Word, WordList};

/// How many readings of the audio a search keeps. Wider ones take longer and hear no better.
const BEAM: usize = 8;

thread_local! {
    static TEXT: RefCell<String> = const { RefCell::new(String::new()) };
}

fn say(text: impl Into<String>) {
    let text = text.into();
    TEXT.with_borrow_mut(|out| *out = text);
}

/// Where the text of the last call starts: what was heard, or why the call failed. UTF-8, valid until the next call.
#[unsafe(no_mangle)]
pub extern "C" fn text_ptr() -> *const u8 {
    TEXT.with_borrow(|text| text.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn text_len() -> usize {
    TEXT.with_borrow(|text| text.len())
}

fn layout(n: usize) -> std::alloc::Layout {
    std::alloc::Layout::from_size_align(n.max(1), 16).expect("a buffer below 2 GiB")
}

/// `n` bytes for JavaScript to fill, aligned for f32. Null when the memory is used up.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    // SAFETY: the layout has a size above zero.
    unsafe { std::alloc::alloc(layout(n)) }
}

/// # Safety
/// `p` came from `alloc(n)` and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(p: *mut u8, n: usize) {
    unsafe { std::alloc::dealloc(p, layout(n)) }
}

/// # Safety
/// `p` points to `n` values of `T` that stay as they are for `'a`.
unsafe fn slice<'a, T>(p: *const T, n: usize) -> &'a [T] {
    if n == 0 { &[] } else { unsafe { std::slice::from_raw_parts(p, n) } }
}

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    /// Seconds from a clock that never goes back.
    fn now() -> f64;
}

/// Loads a speech model (.tzf, unpacked) with the voice detector (silero_vad.onnx). Both are copied, so their buffers can
/// go. Null when a file is damaged: the text says why.
///
/// # Safety
/// Each pointer points to as many bytes as its length says.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn model_new(asr: *const u8, asr_len: usize, vad: *const u8, vad_len: usize) -> *mut Models {
    let files = unsafe { Files { asr: slice(asr, asr_len), vad: slice(vad, vad_len) } };
    match Models::load(files) {
        Ok(models) => Box::into_raw(Box::new(models)),
        Err(why) => {
            say(why);
            std::ptr::null_mut()
        }
    }
}

/// # Safety
/// `m` came from `model_new`, and everything made from it is gone.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn model_free(m: *mut Models) {
    drop(unsafe { Box::from_raw(m) });
}

/// A list of words for this model, for the modes that hear them: one a line, in lower case and in the order of their bytes,
/// with a line break after the last too. The list is copied.
///
/// # Safety
/// `m` came from `model_new`. `list` points to `n` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn words_new(m: *const Models, list: *const u8, n: usize) -> *mut WordList {
    let (models, list) = unsafe { (&*m, slice(list, n)) };
    Box::into_raw(Box::new(models.word_list(std::str::from_utf8(list).unwrap_or(""))))
}

/// # Safety
/// `words` came from `words_new`, and everything made with it is gone.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn words_free(words: *mut WordList) {
    drop(unsafe { Box::from_raw(words) });
}

/// Adds words to a text, with a space between them where the language writes one.
fn add(text: &mut String, words: &[Word]) {
    for word in words {
        if !text.is_empty() && !word.join {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
}

/// Someone speaking: the words come as they speak.
pub struct Live {
    session: Session<'static>,
    /// The sentences that no longer change.
    done: String,
    /// The words that still can.
    open: String,
}

impl Live {
    fn on(&mut self, events: Vec<Event>) {
        for event in events {
            match event {
                Event::Commit(words) => {
                    add(&mut self.done, &words);
                    self.open.clear();
                }
                Event::Partial { open, tail } => {
                    self.open.clear();
                    add(&mut self.open, &open);
                    // A single letter is mostly the word before it once more, about to be recognised as that.
                    if tail.iter().map(|word| word.text.chars().count()).sum::<usize>() > 1 {
                        add(&mut self.open, &tail);
                    }
                }
                Event::Replace(_) | Event::Eou { .. } => {}
            }
        }
        let space = if self.done.is_empty() || self.open.is_empty() { "" } else { " " };
        say(format!("{}{space}{}", self.done, self.open));
    }
}

/// Starts to listen in one mode of the model, such as "uz-Latin-Russian". Another one may follow after a comma, for speech
/// that the first writes nothing for: "en,uz-Latin-Russian". Null when the model has no such mode: the text says why.
///
/// # Safety
/// `m` came from `model_new`, `words` from `words_new` for that model, or it is null; both outlive the result. `mode` points
/// to `mode_len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn live_new(m: *const Models, words: *const WordList, mode: *const u8, mode_len: usize) -> *mut Live {
    let (models, words, mode): (&'static Models, Option<&'static WordList>, _) = unsafe { (&*m, words.as_ref(), slice(mode, mode_len)) };
    let mode = std::str::from_utf8(mode).unwrap_or("");
    let (mode, also) = mode.split_once(',').map_or((mode, None), |(mode, also)| (mode, Some(also)));
    let clock = Box::new(|| unsafe { now() });
    let options = Options { clock: Some(clock), beam: BEAM, ..Options::default() };
    let session = Session::new(models, mode, options).and_then(|mut session| {
        also.map_or(Ok(()), |also| session.set_also(also))?;
        Ok(session)
    });
    match session {
        Ok(mut session) => {
            if let Some(words) = words {
                session.set_words(words);
            }
            Box::into_raw(Box::new(Live { session, done: String::new(), open: String::new() }))
        }
        Err(why) => {
            say(why);
            std::ptr::null_mut()
        }
    }
}

/// Hears `n` more samples. The text is all that was said so far. Returns the seconds since the last speech, or -1 while
/// nobody has spoken yet.
///
/// # Safety
/// `live` came from `live_new`. `pcm` points to `n` samples.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn live_push(live: *mut Live, pcm: *const f32, n: usize) -> f32 {
    let (live, pcm) = unsafe { (&mut *live, slice(pcm, n)) };
    let events = live.session.push(pcm);
    live.on(events);
    live.session.quiet().unwrap_or(-1.0)
}

/// Ends it. The text is all that was said, and final.
///
/// # Safety
/// `live` came from `live_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn live_finish(live: *mut Live) {
    let live = unsafe { &mut *live };
    let events = live.session.finish();
    live.on(events);
}

/// # Safety
/// `live` came from `live_new` and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn live_free(live: *mut Live) {
    drop(unsafe { Box::from_raw(live) });
}

/// Hears a whole clip in one mode of the model. The text is what was said. Returns how sure the model is, as the
/// log-probability of the text (0: certain), or -infinity when it heard no words; NaN when the model has no such mode: the
/// text says why.
///
/// # Safety
/// `m` came from `model_new`, `words` from `words_new` for that model, or it is null. The other pointers point to as many
/// values as their lengths say.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn clip(m: *const Models, words: *const WordList, mode: *const u8, mode_len: usize, pcm: *const f32, n: usize) -> f32 {
    let (models, words, mode, pcm) = unsafe { (&*m, words.as_ref(), slice(mode, mode_len), slice(pcm, n)) };
    let mut clip = match Transcription::new(models, std::str::from_utf8(mode).unwrap_or(""), BEAM) {
        Ok(clip) => clip,
        Err(why) => {
            say(why);
            return f32::NAN;
        }
    };
    if let Some(words) = words {
        clip.set_words(words);
    }
    clip.push(pcm);
    clip.finish();
    let heard: Vec<Word> = clip.flatten().collect();
    let mut text = String::new();
    add(&mut text, &heard);
    say(text);
    if heard.is_empty() { f32::NEG_INFINITY } else { heard.iter().map(|word| word.lp).sum() }
}
