# Enlighten

Look up the words you meet in books, and keep them.

A web app for the phone: type a word, read the definition. It keeps a weekly, monthly and yearly list of what you looked up, and picks five words a week to use in everyday life. Set the book you are reading and new words are saved under it.

## Install (Android)

Open the page in Chrome and tap **Install on this phone** (or menu > Add to Home screen). The dictionary, about 8 MB, saves itself on first open, and lookups then work offline.

## Privacy

Your words are stored only on your phone. A word is sent to dictionaryapi.dev or Wiktionary only when it is missing from the built-in dictionary.

## Releasing changes

- Raise `VERSION` in `sw.js` with every change.
- After rebuilding `dict/`, also raise `enlighten-dict-1` in both `sw.js` and `app.js`.
- `tools/build_dict.py` builds `dict/` from WordNet 3.1 (npm `wordnet-db`). `tools/setup_assets.py` makes the fonts and icons.

## Credits

Definitions: WordNet, Princeton University (`dict/WORDNET-LICENSE.txt`). Online lookups: Wiktionary, CC BY-SA. Fonts: Archivo and Instrument Serif, SIL Open Font License (`fonts/`).
