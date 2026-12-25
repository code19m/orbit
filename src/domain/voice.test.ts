import { describe, expect, it } from 'vitest';
import { type Ear, earsFor, type FieldText, insertHeard, voiceModels, writeDown } from './voice';

const UZBEK: Ear = { model: 'uz', mode: 'uz-Latin-Russian', english: true };
const ENGLISH: Ear = { model: 'uz', mode: 'en', english: true };
const ear = (model: Ear['model'], mode: string): Ear => ({ model, mode, english: false });

describe('voiceModels', () => {
  it('hears Uzbek, Russian and English with one model', () => {
    expect(voiceModels(['uz', 'ru'])).toEqual(['uz']);
    expect(voiceModels(['uz'])).toEqual(['uz']);
  });

  it('takes the smallest model that hears English when there is no other language', () => {
    expect(voiceModels([])).toEqual(['en-ru-uk']);
  });

  it('adds a model for each language that the others do not hear', () => {
    expect(voiceModels(['ru', 'de'])).toEqual(['en-ru-uk', 'fr-de']);
    expect(voiceModels(['es', 'pt', 'fr'])).toEqual(['en-es-it-pt', 'fr-de']);
    expect(voiceModels(['kk', 'ky', 'ru'])).toEqual(['en-ru-uk', 'kk-ky']);
  });

  it('leaves out a language that no model hears', () => {
    expect(voiceModels(['uz', 'xx'])).toEqual(['uz']);
  });
});

describe('earsFor', () => {
  const modes = (...args: Parameters<typeof earsFor>) => earsFor(...args).map(({ mode }) => mode);

  it('hears English, Uzbek and Russian at once', () => {
    expect(earsFor(['en', 'uz', 'ru'], ['uz'])).toEqual([UZBEK]);
  });

  it('listens for as little as it can', () => {
    expect(earsFor(['en'], ['uz'])).toEqual([ENGLISH]);
    expect(modes(['uz'], ['uz'])).toEqual(['uz-Latn']);
    expect(modes(['en', 'uz'], ['uz'])).toEqual(['uz-Latn']);
    expect(modes(['ru'], ['uz'])).toEqual(['uz-Cyrl']);
    expect(modes(['ru'], ['en-ru-uk'])).toEqual(['ru']);
  });

  it('takes several ears where no mode hears every language', () => {
    expect(modes(['en', 'es', 'de'], ['en-es-it-pt', 'fr-de'])).toEqual(['en', 'es', 'de']);
    expect(modes(['en', 'fa'], ['en-fa'])).toEqual(['en', 'fa']);
  });

  it('leans on English words only where English is heard', () => {
    expect(earsFor(['en', 'de'], ['en-ru-uk', 'fr-de'])).toEqual([
      { model: 'en-ru-uk', mode: 'en', english: true },
      { model: 'fr-de', mode: 'de', english: false },
    ]);
  });

  it('finds nothing without a model for the language', () => {
    expect(earsFor(['de'], ['uz'])).toEqual([]);
  });
});

describe('writeDown', () => {
  it('writes Uzbek in the alphabet that Orbit uses', () => {
    expect(writeDown('Şu soʻzni öqib, çiroyli ğoya yoz.', UZBEK, 'text')).toBe(
      'Shu soʻzni oʻqib, chiroyli gʻoya yoz.',
    );
    expect(writeDown('Çoy. Öquvçi. Ğalaba. Şahar.', UZBEK, 'text')).toBe(
      'Choy. Oʻquvchi. Gʻalaba. Shahar.',
    );
  });

  it('leaves the same letters in other languages', () => {
    expect(writeDown('Çok güzel bir şehir.', ear('tr-az', 'tr'), 'text')).toBe(
      'Çok güzel bir şehir.',
    );
  });

  it('writes the English apostrophe in English words only', () => {
    const write = (text: string) => writeDown(text, UZBEK, 'text');
    expect(write('Iʼm sure itʼs what theyʼre after, but I wonʼt.')).toBe(
      "I'm sure it's what they're after, but I won't.",
    );
    expect(write('Weʼll go at five oʼclock, sheʼd said. The managerʼs right.')).toBe(
      "We'll go at five o'clock, she'd said. The manager's right.",
    );
    expect(write('Bu maʼno, taʼm, feʼl, sanʼat va baʼs.')).toBe(
      'Bu maʼno, taʼm, feʼl, sanʼat va baʼs.',
    );
  });

  it('drops the quotation marks and the dots around a word said alone', () => {
    expect(writeDown('«Seven».', ENGLISH, 'text')).toBe('Seven.');
    expect(writeDown('“Seven.”', ENGLISH, 'text')).toBe('Seven.');
    expect(writeDown('Решение...', UZBEK, 'text')).toBe('Решение');
    expect(writeDown('He said «yes» and «no».', ENGLISH, 'text')).toBe('He said «yes» and «no».');
  });

  it('leaves out what the Uzbek model writes for a noise', () => {
    const write = (text: string) => writeDown(text, UZBEK, 'text');
    expect(write('Musiqa.')).toBe('');
    expect(write('Musiqa. Xöp.')).toBe('');
    expect(write('Musiqa')).toBe('');
    expect(write('Musiqa. Что это? Xöp. Musiqa. Bu nima? Xöp.')).toBe('Что это? Bu nima?');
    expect(writeDown('Мусиқа. Как это работает?', ear('uz', 'uz-Cyrl'), 'text')).toBe(
      'Как это работает?',
    );
    // The same words in a sentence were said.
    expect(write('Musiqa tinglayman. Xöp, boramiz.')).toBe('Musiqa tinglayman. Xoʻp, boramiz.');
  });

  it('finds no words in marks alone', () => {
    expect(writeDown(' ! ', ENGLISH, 'text')).toBe('');
    expect(writeDown('...', UZBEK, 'phrase')).toBe('');
  });

  it('writes a phrase without a capital and a full stop', () => {
    const write = (text: string, by = ENGLISH) => writeDown(text, by, 'phrase');
    expect(write('Meticulous.')).toBe('meticulous');
    expect(write('Take into account!')).toBe('take into account');
    expect(write('Kitob.', UZBEK)).toBe('kitob');
    expect(write('Книга.', UZBEK)).toBe('книга');
    expect(write('Işık.', ear('tr-az', 'tr'))).toBe('ışık');
  });

  it('keeps the capital of a word that always has one', () => {
    const write = (text: string, by = ENGLISH) => writeDown(text, by, 'phrase');
    expect(write('Monday.')).toBe('Monday');
    expect(write('English grammar.')).toBe('English grammar');
    expect(write("I'm fed up.")).toBe("I'm fed up");
    expect(write('I see.')).toBe('I see');
    expect(write('API gateway.')).toBe('API gateway');
    expect(write('JavaScript.')).toBe('JavaScript');
    expect(write('Entscheidung.', ear('fr-de', 'de'))).toBe('Entscheidung');
    expect(write('It.')).toBe('it');
  });

  it('takes a few words in an entry for a phrase, and more for a sentence', () => {
    const write = (text: string) => writeDown(text, ENGLISH, 'entry');
    expect(write('Postpone.')).toBe('postpone');
    expect(write('Put off a meeting.')).toBe('Put off a meeting.');
    expect(write('Put off.')).toBe('put off');
    expect(write('What is recursion?')).toBe('What is recursion?');
    expect(write('Stop. Wait.')).toBe('Stop. Wait.');
  });

  it('writes a name with its capital and without a full stop', () => {
    expect(writeDown('Machine learning.', ENGLISH, 'name')).toBe('Machine learning');
  });
});

describe('insertHeard', () => {
  /** `|` is the caret. */
  const shown = ({ value, caret }: FieldText) => `${value.slice(0, caret)}|${value.slice(caret)}`;
  const put = (
    before: string,
    heard: string,
    after = '',
    writes: Parameters<typeof insertHeard>[2] = 'text',
    max?: number,
  ) => {
    const written = insertHeard(heard, ENGLISH, writes, { before, after }, max);
    return written && shown(written);
  };

  it('fills an empty field', () => {
    expect(put('', 'I learn English.')).toBe('I learn English.|');
  });

  it('writes nothing when no words were heard', () => {
    expect(put('one ', ' ', 'two')).toBeNull();
    expect(put('one ', '!', 'two')).toBeNull();
  });

  it('starts a new sentence after a full stop or on a new line', () => {
    expect(put('I read.', 'Then I write.')).toBe('I read. Then I write.|');
    expect(put('I read. ', 'Then I write.')).toBe('I read. Then I write.|');
    expect(put('I read\n', 'Then I write.')).toBe('I read\nThen I write.|');
  });

  it('goes on with an open sentence', () => {
    expect(put('I want to', 'Learn English.')).toBe('I want to learn English.|');
    expect(put('I want to ', 'Learn English.')).toBe('I want to learn English.|');
    expect(put('He said "', 'Yes.')).toBe('He said "Yes.|');
  });

  it('fits between words, without a full stop in the middle of a line', () => {
    expect(put('I', 'Really.', 'want this')).toBe('I really| want this');
    expect(put('I ', 'Really.', ' want this')).toBe('I really| want this');
    expect(put('One', 'Two.', ', three')).toBe('One two|, three');
    expect(put('', 'One.', '\nTwo.')).toBe('One.|\nTwo.');
  });

  it('puts each entry of a list on a line of its own', () => {
    expect(put('postpone', 'Put off.', '', 'entries')).toBe('postpone\nput off|');
    expect(put('postpone\n', 'Put off.', '', 'entries')).toBe('postpone\nput off|');
    expect(put('', 'Put off.', '', 'entries')).toBe('put off|');
  });

  it('starts a line for each thing that was said', () => {
    expect(put('', 'Put off. Kitob. What is a heap?', '', 'entries')).toBe(
      'put off\nkitob\nWhat is a heap?|',
    );
    expect(put('', 'Version 2.5 is out. Xöp.', '', 'entries')).toBe('Version 2.5 is out.|');
    expect(writeDown('书。水果。', ear('zh', 'zh-Hans'), 'entries')).toBe('书\n水果');
  });

  it('does not take a shortened word for the end of an entry', () => {
    const lines = (heard: string) => writeDown(heard, ENGLISH, 'entries').split('\n');
    expect(lines('Mr. Smith is my English teacher. I met Dr. Brown yesterday.')).toEqual([
      'Mr. Smith is my English teacher.',
      'I met Dr. Brown yesterday.',
    ]);
    expect(lines('It starts at five p.m. tomorrow. She moved to the U.S.  last year.')).toEqual([
      'It starts at five p.m. tomorrow.',
      'She moved to the U.S.  last year.',
    ]);
    expect(
      lines(
        'J. K. Rowling wrote it. My sister is taller than I. We live in the U.S. My brother does too.',
      ),
    ).toEqual([
      'J. K. Rowling wrote it.',
      'My sister is taller than I.',
      'We live in the U.S.',
      'My brother does too.',
    ]);
  });

  it('never joins two entries, wherever the caret is', () => {
    expect(put('', 'Cherry.', 'banana', 'entries')).toBe('cherry|\nbanana');
    expect(put('apple\n', 'Cherry.', 'banana', 'entries')).toBe('apple\ncherry|\nbanana');
    expect(put('apple', 'Cherry.', '\nbanana', 'entries')).toBe('apple\ncherry|\nbanana');
    expect(put('apple\n', 'Cherry.', '\nbanana', 'entries')).toBe('apple\ncherry|\nbanana');
    // In the middle of one, it comes after it.
    expect(put('app', 'Cherry.', 'le\nbanana', 'entries')).toBe('apple\ncherry|\nbanana');
  });

  it('takes the place of what is selected in an entry, and stays in its line', () => {
    const replace = (before: string, heard: string, after: string) => {
      const written = insertHeard(heard, ENGLISH, 'entries', { before, after, selected: true });
      return written && shown(written);
    };
    expect(replace('put off the ', 'Meeting.', '\nbanana')).toBe('put off the meeting|\nbanana');
    expect(replace('', 'Delay.', ' the meeting')).toBe('delay| the meeting');
    expect(replace('apple\n', 'Cherry. What is a heap?', '\nbanana')).toBe(
      'apple\ncherry\nWhat is a heap?|\nbanana',
    );
    expect(replace('', 'Cherry.', '')).toBe('cherry|');
  });

  it('goes on with a name as it was heard', () => {
    expect(put('Machine', 'Learning.', '', 'name')).toBe('Machine Learning|');
  });

  it('keeps to the length the field takes', () => {
    expect(put('one', 'Two three.', '', 'text', 7)).toBe('one two|');
    expect(put('one', 'Two.', '', 'text', 3)).toBe('one|');
  });
});
