export { type AndroidWindow, isAndroid } from './android';
export { type CodeWindow, isCodeFailure, reloadApp, watchCode } from './code';
export {
  type Connection,
  type ConnectionWindow,
  createConnection,
  type Server,
} from './connectivity';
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
export { insistOnScript } from './script';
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
export { ListenError, type ListenFailure } from './speech-input/errors';
export {
  createVoiceInput,
  type Heard,
  type Listening,
  VOICE_LICENCES_URL,
  type VoiceFiles,
  type VoiceInput,
  type VoiceListenOptions,
} from './speech-input/voice-input';
