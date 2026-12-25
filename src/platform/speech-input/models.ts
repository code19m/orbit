import type { VoiceModel } from '~/domain/voice';

/**
 * TinyASR's models (ADR 0021), as TelegramMessenger publishes them: gzipped, on Hugging Face and
 * in the source repository. Both addresses name a fixed commit, and both files unpack to the
 * same bytes, which are checked against `sha256`.
 */
export const SOURCES = [
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/7a22af6ecb5b28aab96afb92be6b528b079a4d7d/models/',
  'https://raw.githubusercontent.com/dkaraush/tinyasr/39021c5372df3d311c9968583c60331e03ab097b/models/',
] as const;

/** One file that voice input needs on the device. */
export interface VoiceFile {
  /** Its name at every source, before ".gz". */
  readonly name: string;
  /** The size of the download, which differs by a few bytes between the sources. */
  readonly download: number;
  /** The size unpacked. */
  readonly bytes: number;
  /** Of the unpacked bytes. */
  readonly sha256: string;
}

/** Silero VAD tells speech from silence and noise. Every model needs it. */
export const VOICE_DETECTOR: VoiceFile = {
  name: 'silero_vad.onnx',
  download: 1_936_861,
  bytes: 2_204_103,
  sha256: 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31',
};

export const MODEL_FILES: Readonly<Record<VoiceModel, VoiceFile>> = {
  uz: {
    name: 'uz.tzf',
    download: 34_192_850,
    bytes: 39_151_265,
    sha256: '1d792a998e99f902e9fb5222efcbf9c0672bcd933f7b547f796dc5e29586058a',
  },
  'en-ru-uk': {
    name: 'en-ru-uk.tzf',
    download: 33_400_935,
    bytes: 38_257_705,
    sha256: '78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69',
  },
  'en-es-it-pt': {
    name: 'en-es-it-pt.tzf',
    download: 32_201_841,
    bytes: 36_923_569,
    sha256: '93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3',
  },
  'en-fa': {
    name: 'en-fa.tzf',
    download: 30_111_631,
    bytes: 34_619_127,
    sha256: '35464d05b0f542c898a1194fb7d5abcb99f2743760abcf4dc48934e08a0583c8',
  },
  ar: {
    name: 'ar.tzf',
    download: 31_288_207,
    bytes: 47_732_701,
    sha256: '9d7104277ee5cb5e6e2b66ad135ea1eea841ea43b1eb4108227e1ad47bcfaf41',
  },
  'fr-de': {
    name: 'fr-de.tzf',
    download: 32_274_593,
    bytes: 37_013_290,
    sha256: '18d414e8063fc51930fde88790432d1072043f8a23962c494371471d3cdbb4dc',
  },
  'hi-mr-ur': {
    name: 'hi-mr-ur.tzf',
    download: 31_845_599,
    bytes: 42_916_681,
    sha256: '8b936c34c4aa1857425c016e5e304db87419129d3509835fd539ade5ddd4a133',
  },
  ja: {
    name: 'ja.tzf',
    download: 38_764_152,
    bytes: 43_302_166,
    sha256: 'a26b9d0a81371d26fd8bb53feff6488051496d9843da86a74f5838dc560b6da8',
  },
  'kk-ky': {
    name: 'kk-ky.tzf',
    download: 37_766_871,
    bytes: 42_249_763,
    sha256: '10a4794ec58ad81a25be9e41e15c06f7a0e8fb567091730cdf69309a50a094fd',
  },
  ko: {
    name: 'ko.tzf',
    download: 37_771_646,
    bytes: 42_241_406,
    sha256: 'e35c44fd5da9f41daed7a7a2f18ef5cf3c00946a828de698258a28dce367dc4b',
  },
  tg: {
    name: 'tg.tzf',
    download: 36_742_404,
    bytes: 41_182_427,
    sha256: '1b08f1e609a6d5f92e7f1e38ef9177318736edba49846278df07078a0ae0fd21',
  },
  tk: {
    name: 'tk.tzf',
    download: 36_778_359,
    bytes: 41_178_490,
    sha256: '949368e54cf9627e7efb169359b4efbc371a05f72db30a0065d5cb939d579fac',
  },
  'tr-az': {
    name: 'tr-az.tzf',
    download: 31_313_514,
    bytes: 37_020_527,
    sha256: '7026d94521e77c9a85daa14a24a5b255cb27fce9455de2bb4d1c92a3ff2cd3e6',
  },
  zh: {
    name: 'zh.tzf',
    download: 37_248_441,
    bytes: 49_852_403,
    sha256: '77e634e6b16298862169df056b9f279dc9d4fd13f982eccc4f690c86a35e1bdd',
  },
};
