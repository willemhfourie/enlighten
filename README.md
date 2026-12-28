# Dog-ear

Look up the words you meet in books, and keep them.

A web app for the phone: type a word, read the definition. It keeps a weekly, monthly and yearly list of what you looked up. This week lists every word you looked up by day, to tick off once you have used it, and any word can have a note. Set the book you are reading and new words are saved under it.

## Install (Android)

Open the page in Chrome and tap **Install on this phone** (or menu > Add to Home screen). The dictionary saves itself on first open, and lookups then work offline.

## Privacy

Your words are stored only on your phone. A word is sent to dictionaryapi.dev or Wiktionary only when it is missing from the built-in dictionary.

## Releasing changes

- Raise `VERSION` in `sw.js` and `APP_VERSION` in `app.js` with every change.
- After rebuilding `dict/`, also raise the `enlighten-dict-` number in both `sw.js` and `app.js`.
- `tools/build_detail.py` builds `detail/` from the kaikki.org Wiktionary extract and Tatoeba. After rebuilding it, raise the `enlighten-detail-` number in both `sw.js` and `app.js`.
- `tools/build_dict.py` builds `dict/` from WordNet 3.1 (npm `wordnet-db`) and the CMU Pronouncing Dictionary. `tools/setup_assets.py` makes the fonts and icons.

## Credits

Sentences, origins, word forms and plainer meanings (`detail/`): adapted from Wiktionary, CC BY-SA 4.0, through the kaikki.org extract, and Tatoeba, CC BY 2.0, with each sentence number shown in the app. `detail/` is shared under CC BY-SA 4.0.

Definitions: WordNet, Princeton University (`dict/WORDNET-LICENSE.txt`). Pronunciations: CMU Pronouncing Dictionary (`dict/CMUDICT-LICENSE.txt`). Online lookups: Wiktionary, CC BY-SA. Fonts: Archivo, Instrument Serif, Anton and Roboto Serif, SIL Open Font License (`fonts/`).
