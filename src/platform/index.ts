export { createOnline, type OnlineWindow } from './connectivity';
export {
  createDevicePrefs,
  type DevicePrefs,
  PREFS_PREFIX,
  type PrefsWindow,
  type VoiceChoices,
} from './prefs';
export {
  blobToBase64,
  type Clip,
  isRecordingSupported,
  MAX_RECORDING_MS,
  type MediaRecorderLike,
  type Microphone,
  pickMimeType,
  type RecorderHost,
  type Recording,
  RecordingError,
  type RecordingFailure,
  type RecordOptions,
  startRecording,
} from './recorder';
export {
  ACCENT_LANG,
  type Accent,
  chooseVoice,
  createVoices,
  isSpeechSupported,
  type SpeakOptions,
  SpeechError,
  type SpeechHost,
  speak,
  type Utterance,
  type VoiceSource,
  type VoicesByAccent,
} from './speech';
