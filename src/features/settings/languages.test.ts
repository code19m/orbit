import { expect, it } from 'vitest';
import { earsFor, voiceModels } from '~/domain/voice';
import { languagesToAdd } from './languages';

it.each(languagesToAdd([]))('offers $label, which voice input hears', ({ value }) => {
  expect(earsFor([value], voiceModels([value]))).toHaveLength(1);
});
