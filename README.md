# One Concept a Day

A private family app: one new concept a day for kids aged 6 to 9, in Hebrew, European Portuguese and English, with narration. No accounts, no ads, no trackers.

Each concept is a small game: a question to guess, a three part story with Lumi, the reveal, a real world mission and a question for dinner. Finishing it adds a card to the shared album. Only one new concept opens per day (Lisbon time); collected cards can be replayed any time, and a missed day loses nothing.

## How it works

- `content/concepts/*.json`: the concepts, in all three languages. Field `n` is each concept's place in the line; new concepts go at the end.
- `content/ui.json`: interface text.
- `app/`: the static web app (no framework, no build step). `logic.js` holds the one a day rule.
- `scripts/build.py`: checks every concept, creates missing narration with edge-tts, and assembles the site. A concept with any failed check or missing Hebrew narration is left out (quarantined). If nothing passes, the build fails and the live version stays as it was.
- `.github/workflows/deploy.yml`: on every push to `main`, runs the tests, builds, stores new narration in `audio/`, and publishes to GitHub Pages.

## Local check

```
node --test tests/*.test.mjs
python scripts/build.py --allow-missing-audio
cd site && python -m http.server 8765
```

## Cost

Public repository on GitHub Pages and GitHub Actions: free. Narration uses the free edge-tts voices at build time only.
