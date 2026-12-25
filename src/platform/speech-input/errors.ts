/** Why voice input fails, told apart by what the learner can do about it. */

export type MicrophoneFailure =
  /** The learner, the browser or the system does not allow it. */
  | 'denied'
  | 'no-microphone'
  /** Another app holds it, or it stopped working. */
  | 'busy'
  | 'failed';

export class MicrophoneError extends Error {
  override readonly name = 'MicrophoneError';
  constructor(
    readonly reason: MicrophoneFailure,
    options?: ErrorOptions,
  ) {
    super(`The microphone did not start: ${reason}`, options);
  }
}

export type ListenFailure =
  | MicrophoneFailure
  /** The microphone gives nothing at all, as when it is switched off. */
  | 'silent'
  /** The speech engine did not start, or broke. */
  | 'engine';

export class ListenError extends Error {
  override readonly name = 'ListenError';
  constructor(
    readonly reason: ListenFailure,
    options?: ErrorOptions,
  ) {
    super(`Could not listen: ${reason}`, options);
  }
}

/** Why a file did not come: no source could be reached, or this device has no room for it. */
export type DownloadFailure = 'connection' | 'space';

export class DownloadError extends Error {
  override readonly name = 'DownloadError';
  constructor(
    readonly reason: DownloadFailure,
    options?: ErrorOptions,
  ) {
    super(`A voice file could not be downloaded: ${reason}`, options);
  }
}
