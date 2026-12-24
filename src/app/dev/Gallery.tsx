import { createSignal, For, Show } from 'solid-js';
import {
  Badge,
  Banner,
  BottomBar,
  Button,
  Chip,
  ChipRow,
  Disclosure,
  EmptyState,
  IconButton,
  ListEditor,
  ListRowLink,
  Menu,
  RouteLine,
  SegmentedControl,
  Select,
  Sheet,
  ShimmerText,
  Skeleton,
  Stepper,
  Surface,
  Switch,
  showToast,
  TextField,
  ToastRegion,
} from '~/ui';
import styles from './Gallery.module.css';

/** Development-only page that shows every ui component, for visual and keyboard checks. */
export default function Gallery() {
  const [topic, setTopic] = createSignal('All topics');
  const [newCards, setNewCards] = createSignal<'0' | '5' | '10'>('10');
  const [accent, setAccent] = createSignal<'us' | 'uk'>('us');
  const [kind, setKind] = createSignal<'auto' | 'vocab' | 'grammar' | 'question'>('auto');
  const [text, setText] = createSignal('');
  const [sheet, setSheet] = createSignal(false);
  const [dark, setDark] = createSignal(document.documentElement.dataset.theme === 'dark');
  const [done, setDone] = createSignal(7);
  const [voice, setVoice] = createSignal<'samantha' | 'daniel' | 'google-uk'>('daniel');
  const [target, setTarget] = createSignal(0.85);
  const [bar, setBar] = createSignal(false);
  const [barHint, setBarHint] = createSignal(false);
  const [examples, setExamples] = createSignal([
    'She keeps meticulous notes of every experiment.',
    'The report was meticulous.',
  ]);

  const toast = () =>
    showToast({
      message: 'Saved to Inbox.',
      action: { label: 'Undo', onAction: () => {} },
    });

  const toggleTheme = (on: boolean) => {
    setDark(on);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
  };

  return (
    <main class={styles.page}>
      <header class={styles.shell}>
        <span class={styles.brand}>Orbit</span>
        <IconButton icon="search" label="Search" variant="shell" />
      </header>
      <Banner icon="wifi-off">No connection. Saving and AI are paused.</Banner>

      <div class={styles.content}>
        <Switch label="Dark theme" checked={dark()} onChange={toggleTheme} />

        <section class={styles.section}>
          <h2 class={styles.h2}>Buttons</h2>
          <Button block>Start · 16 cards</Button>
          <div class={styles.row}>
            <Button variant="secondary" size="medium" icon="message">
              Ask or change
            </Button>
            <Button variant="ghost" size="medium" icon="refresh">
              Retry
            </Button>
            <Button variant="danger" size="medium" icon="trash">
              Discard
            </Button>
            <Button size="medium" busy>
              Saving
            </Button>
          </div>
          <div class={styles.row}>
            <IconButton icon="mic" label="Speak instead of typing" variant="soft" round />
            <IconButton icon="stop" label="Stop recording" variant="recording" round />
            <IconButton icon="volume" label="Play US pronunciation" />
            <Menu
              label="More actions"
              items={[
                { label: 'Edit card', icon: 'pencil', onSelect: () => {} },
                { label: 'Draft again', icon: 'refresh', onSelect: () => {} },
                { label: 'Discard', icon: 'trash', danger: true, onSelect: () => {} },
              ]}
            />
          </div>
        </section>

        <section class={styles.section}>
          <h2 class={styles.h2}>Chips and choices</h2>
          <ChipRow label="Topic" scroll>
            <For each={['All topics', 'Everyday English', 'LLM systems', 'Grammar', 'Idioms']}>
              {(name) => (
                <Chip pressed={topic() === name} onClick={() => setTopic(name)}>
                  {name}
                </Chip>
              )}
            </For>
          </ChipRow>
          <SegmentedControl
            label="New cards at once"
            description="0 turns new cards off."
            options={[
              { value: '0', label: '0' },
              { value: '5', label: '5' },
              { value: '10', label: '10' },
            ]}
            value={newCards()}
            onChange={setNewCards}
          />
          <SegmentedControl
            label="Accent"
            options={[
              { value: 'us', label: 'US' },
              { value: 'uk', label: 'UK' },
            ]}
            value={accent()}
            onChange={setAccent}
          />
          {/* Four options whose labels wrap on a narrow phone. */}
          <SegmentedControl
            label="Kind"
            options={[
              { value: 'auto', label: 'Let the AI decide' },
              { value: 'vocab', label: 'Word or phrase' },
              { value: 'grammar', label: 'Grammar' },
              { value: 'question', label: 'Question' },
            ]}
            value={kind()}
            onChange={setKind}
          />
          <Select
            label="UK voice"
            description="Voices come from this device."
            options={[
              { value: 'samantha', label: 'Samantha' },
              { value: 'daniel', label: 'Daniel' },
              { value: 'google-uk', label: 'Google UK English Female' },
            ]}
            value={voice()}
            onChange={setVoice}
          />
          <Stepper
            label="Recognize"
            description="Cards you want to understand when you meet them."
            value={target()}
            min={0.7}
            max={0.97}
            step={0.01}
            formatOptions={{ style: 'percent' }}
            onChange={setTarget}
          />
        </section>

        <section class={styles.section}>
          <h2 class={styles.h2}>Route line</h2>
          <Surface>
            <div class={styles.stack}>
              <RouteLine total={11} done={done()} current label={`Card ${done() + 1} of 11`} />
              <div class={styles.meta}>
                <span>Card {done() + 1} of 11</span>
              </div>
            </div>
          </Surface>
          <div class={styles.row}>
            <Button
              size="small"
              variant="secondary"
              onClick={() => setDone((d) => Math.max(0, d - 1))}
            >
              Back
            </Button>
            <Button
              size="small"
              variant="secondary"
              onClick={() => setDone((d) => Math.min(10, d + 1))}
            >
              Next
            </Button>
          </div>
          <RouteLine total={20} done={12} current label="Card 13 of 20" />
          <RouteLine total={120} done={45} current label="Card 46 of 120" />
          <RouteLine total={120} done={3} current label="Card 4 of 120" />
        </section>

        <section class={styles.section}>
          <h2 class={styles.h2}>Fields</h2>
          <TextField
            label="Add to Inbox"
            hideLabel
            placeholder="Save a word, phrase or question"
            value={text()}
            onChange={setText}
            multiline
            rows={2}
            trailing={<IconButton icon="mic" label="Speak instead of typing" size="compact" />}
          />
          <TextField
            label="About me"
            description="Helps the AI choose examples. Up to 500 characters."
            value=""
            onChange={() => {}}
            error="Too long by 12 characters."
          />
          <ListEditor
            label="Examples"
            items={examples()}
            onChange={setExamples}
            create={() => ''}
            itemLabel={(index) => `Example ${index + 1}`}
            addLabel="Add an example"
            min={1}
            max={4}
          >
            {(example, index, set) => (
              <TextField
                label={`Example ${index() + 1}`}
                hideLabel
                multiline
                rows={1}
                value={example()}
                onChange={set}
              />
            )}
          </ListEditor>
        </section>

        <section class={styles.section}>
          <h2 class={styles.h2}>Surfaces and states</h2>
          <Surface padding="none">
            <ListRowLink href="#" icon="inbox" detail="6 drafts ready">
              Inbox
            </ListRowLink>
            <ListRowLink href="#" icon="library" detail={<Badge count={3} label="3 new" />}>
              Library
            </ListRowLink>
          </Surface>
          <Surface>
            <div class={styles.loading}>
              <ShimmerText>Writing down what you said</ShimmerText>
              <div class={styles.stack}>
                <Skeleton width="60%" />
                <Skeleton width="85%" />
              </div>
            </div>
          </Surface>
          <Disclosure title="Practice sentences (8)">
            <p>She went out regardless of the rain.</p>
          </Disclosure>
          <Surface>
            <EmptyState
              title="Nothing is due."
              action={
                <Button variant="secondary" size="medium">
                  Practise ahead
                </Button>
              }
            >
              Practise ahead brings back the cards you are closest to forgetting.
            </EmptyState>
          </Surface>
        </section>

        <section class={styles.section}>
          <h2 class={styles.h2}>Overlays</h2>
          <div class={styles.row}>
            <Button variant="secondary" size="medium" onClick={() => setSheet(true)}>
              Open sheet
            </Button>
            <Button variant="secondary" size="medium" onClick={toast}>
              Show toast
            </Button>
          </div>
          <Switch label="Bottom bar" checked={bar()} onChange={setBar} />
        </section>
      </div>

      {/* A screen's bar of actions. Toasts show above it, and move when it grows or goes. */}
      <Show when={bar()}>
        <BottomBar class={styles.bar}>
          <Show when={barHint()}>
            <p class={styles.barHint}>A second line makes the bar taller.</p>
          </Show>
          <div class={styles.row}>
            <Button variant="secondary" onClick={() => setBarHint(!barHint())}>
              {barHint() ? 'Remove line' : 'Add line'}
            </Button>
            <Button onClick={toast}>Show toast</Button>
          </div>
        </BottomBar>
      </Show>

      <Sheet
        open={sheet()}
        onOpenChange={setSheet}
        title="Add to Inbox"
        footer={
          <Button block onClick={() => setSheet(false)}>
            Save
          </Button>
        }
      >
        <TextField
          label="Text"
          hideLabel
          placeholder="Save a word, phrase or question"
          value={text()}
          onChange={setText}
          multiline
        />
      </Sheet>
      <ToastRegion />
    </main>
  );
}
