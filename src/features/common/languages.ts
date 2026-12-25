const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** A language's English name, such as "Uzbek" for "uz". */
export const languageName = (code: string): string => languageNames.of(code) ?? code;
