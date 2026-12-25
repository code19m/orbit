import { SAMPLE_RATE } from './engine';
import { MicrophoneError, type MicrophoneFailure } from './errors';
import workletUrl from './microphone-worklet?worker&url';
import { createResampler } from './resample';

/** The browser's names for why it gives no microphone. */
const REASONS: Readonly<Record<string, MicrophoneFailure>> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'no-microphone',
  OverconstrainedError: 'no-microphone',
  NotReadableError: 'busy',
  AbortError: 'busy',
};

/** The parts of the browser that a microphone takes. Tests pass fakes. */
export interface MicrophoneHost {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createContext(): AudioContext;
  createWorklet(context: AudioContext): AudioWorkletNode;
}

const browser: MicrophoneHost = {
  getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
  createContext: () => new AudioContext({ latencyHint: 'interactive' }),
  createWorklet: (context) =>
    new AudioWorkletNode(context, 'orbit-microphone', {
      channelCount: 1,
      channelCountMode: 'explicit',
    }),
};

/**
 * Opens the microphone, which asks the learner the first time. `onAudio` gets what it hears as
 * 16 kHz mono; `onEnd` is called when it goes away, as when a headset is unplugged. The result
 * closes it. Rejects with {@link MicrophoneError}.
 */
export async function openMicrophone(
  onAudio: (pcm: Float32Array<ArrayBuffer>) => void,
  onEnd: () => void,
  host: MicrophoneHost = browser,
): Promise<() => void> {
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  const close = () => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    if (context && context.state !== 'closed') void context.close();
  };
  try {
    // The models learned from sound as it is. What browsers do for calls takes away from speech,
    // and on phones it turns down whatever else is playing.
    const processing = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    stream = await host.getUserMedia({ audio: { channelCount: 1, ...processing } });
    context = host.createContext();
    await context.audioWorklet.addModule(workletUrl);
    if (context.state === 'suspended') await context.resume();
    const node = host.createWorklet(context);
    const resample = createResampler(context.sampleRate, SAMPLE_RATE);
    node.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) =>
      onAudio(resample(data));
    for (const track of stream.getAudioTracks()) track.onended = onEnd;
    // It plays nothing: a browser may skip a node that leads nowhere.
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
    return () => {
      node.port.onmessage = null;
      close();
    };
  } catch (cause) {
    close();
    const name = cause instanceof Error ? cause.name : '';
    throw new MicrophoneError(REASONS[name] ?? 'failed', { cause });
  }
}
