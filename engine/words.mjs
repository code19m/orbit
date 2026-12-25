// Writes dist/words.txt, the English words the engine leans on (tinyasr.patch, src/words.rs): one a line, in lower
// case, in the order of their bytes. Sources, both free to use (LICENSE.txt): SCOWL's common to less common words, and
// cspell's software terms. The names are Unicode's and a few more.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const SCOWL = 'wordlist-english@1.2.1';
const TERMS = '@cspell/dict-software-terms@5.4.16';

/** SCOWL's sizes stop at 70: larger ones hold words that hardly anyone knows, and more ways to be misheard. */
const SIZES = [10, 20, 35, 40, 50, 55, 60, 70];
const SPELLINGS = ['english', 'american', 'british'];

/** SCOWL leaves these out. "it's" and "I'll" need no place: the engine reads an apostrophe after any word. */
const CONTRACTIONS =
  "isn't aren't wasn't weren't don't doesn't didn't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't mustn't needn't";

/** SCOWL leaves out names too. These come up in sentences; every other name costs a little, and gets through when clear. */
const NAMES = `
monday tuesday wednesday thursday friday saturday sunday
january february march april may june july august september october november december
christmas easter ramadan navruz mr mrs ms dr tv usa uk uae eu ok
american british australian canadian mexican brazilian european asian african indian pakistani iranian israeli swiss
belgian austrian egyptian moroccan nigerian argentinian colombian korean vietnamese indonesian malaysian filipino soviet
america england scotland wales britain europe asia africa korea
london paris berlin madrid rome moscow istanbul ankara dubai tokyo beijing seoul delhi york boston chicago seattle
washington angeles francisco california texas tashkent samarkand bukhara khiva andijan namangan fergana nukus almaty astana
bishkek dushanbe ashgabat kazan
iphone ipad macbook youtube instagram whatsapp facebook tiktok netflix spotify wikipedia chatgpt openai deepseek linkedin`;

/** The names of the world's countries and languages, as Unicode has them in English. */
function* namesOfPlaces() {
  const letters = [...'abcdefghijklmnopqrstuvwxyz'];
  const codes = letters.flatMap((a) => letters.map((b) => a + b));
  for (const [type, form] of [
    ['region', (code) => code.toUpperCase()],
    ['language', (code) => code],
  ]) {
    const names = new Intl.DisplayNames(['en'], { type, fallback: 'none' });
    for (const code of codes) yield names.of(form(code)) ?? '';
  }
}

const target = new URL('target/words/', import.meta.url);
function unpack(name) {
  const folder = new URL(`${name.replace(/\W/g, '-')}/`, target);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const options = { cwd: folder, encoding: 'utf8' };
  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', name], options));
  execFileSync('tar', ['-xzf', packed.filename], options);
  return (path) => readFileSync(new URL(`package/${path}`, folder));
}

const words = new Set(['a', 'i', ...CONTRACTIONS.split(' '), ...NAMES.trim().split(/\s+/)]);

for (const name of namesOfPlaces())
  for (const word of name.toLowerCase().split(/[^\p{L}]+/u))
    if (/^[a-z]{4,}$/.test(word)) words.add(word);

const scowl = unpack(SCOWL);
for (const size of SIZES)
  for (const spelling of SPELLINGS)
    for (const entry of JSON.parse(scowl(`${spelling}-words-${size}.json`).toString())) {
      const word = entry.toLowerCase();
      if (/^[a-z]{2,}$/.test(word)) words.add(word);
    }

const terms = unpack(TERMS);
const lists = [
  gunzipSync(terms('dict/softwareTerms.txt.gz')),
  terms('dict/software-tools.txt'),
  terms('dict/webServices.txt'),
  terms('dict/networkingTerms.txt'),
];
for (const line of lists.join('\n').split('\n')) {
  const word = line.split('#')[0].trim().toLowerCase();
  if (/^[a-z]{3,}$/.test(word)) words.add(word);
}

mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('dist/words.txt', import.meta.url), `${[...words].sort().join('\n')}\n`);
console.log(`${words.size} words`);
