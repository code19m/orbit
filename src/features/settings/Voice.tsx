import { Show } from 'solid-js';
import { languageName } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceModels, VoiceModelsMessage } from '~/features/voice';
import { VOICE_LICENCES_URL } from '~/platform';
import { ButtonLink, Field, Fields, Hint } from '~/ui';
import { Section } from './Section';

const PRIVATE =
  'Speak into any text field instead of typing. This device turns it into text itself: your voice is not sent anywhere.';

/**
 * Voice input (screens.md §9, ADR 0021): what it hears, and the speech models on this device.
 * Every browser gets the engine with the app, so the licences are there for all.
 */
export function Voice() {
  const app = useApp();
  const languages = () => ['en', ...app.settings().translationLanguages].map(languageName);
  return (
    <Section title="Voice input" hint={PRIVATE}>
      <Fields>
        <Show
          when={app.voice.supported}
          fallback={<Field label="Speech model">Not supported by this browser</Field>}
        >
          <Field
            label="Languages"
            hint={<Hint about="Languages" text="English and your translation languages." />}
          >
            {languages().join(', ')}
          </Field>
          <Field
            label="Speech model"
            hint={
              <Hint
                about="Speech model"
                text="It knows your languages. This device downloads it once and keeps it."
              />
            }
            message={<VoiceModelsMessage />}
          >
            <VoiceModels removable />
          </Field>
        </Show>
        <Field label="Engine">
          <span>TinyASR</span>
          <ButtonLink href={VOICE_LICENCES_URL} target="_blank" variant="secondary" size="small">
            Licences
          </ButtonLink>
        </Field>
      </Fields>
    </Section>
  );
}
