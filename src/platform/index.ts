export { type AndroidWindow, isAndroid } from './android';
export { createOnline, type OnlineWindow } from './connectivity';
export { type DeviceKind, type DeviceWindow, deviceKind } from './device';
export { createDeviceStore, type DeviceStore } from './device-store';
export { downloadFile } from './download';
export { commandKey, type KeyboardWindow } from './keyboard';
export { isDirectAppLaunch, type LaunchWindow } from './launch';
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
  chooseVoice,
  createVoices,
  isSpeechSupported,
  type SpeakOptions,
  SpeechError,
  type SpeechHost,
  speak,
  stopSpeaking,
  type Utterance,
  type VoiceSource,
  type VoicesByAccent,
} from './speech';
