# Plateful

A phone app for strength training, food and the training plan. A static progressive web app: no build step, no
framework, works offline. Add it to the home screen from Safari (Share → Add to Home Screen).

- **Today:** the next session in the queue, last night's sleep (a short night switches the session to its short
  day), the morning mobility routine with hold timers, food left today, bodyweight.
- **Train:** the session sheet: warm-up, every exercise with sets × reps, effort, rest, swaps, a kg/lb label per
  exercise, last time's numbers and next week's advice (double progression), a rest timer.
- **Food:** a food log with 645 foods, targets from Mifflin-St Jeor with per-kg protein and fat, dry and drinking
  days.
- **Progress:** estimated-max trends per lift, weekly hard sets per muscle group against the plan, sessions per
  week, bodyweight and food averages.
- **Plan:** the block's reasoning, research notes, the coach's weekly reviews, next-block proposals to approve or
  comment on, the exercise library, and shareable summaries.

## Data

The app holds no data of its own. Everything (program, log, food, body) is JSON in a separate **private** GitHub
repository that the app reads and writes through the GitHub API with a fine-grained token, entered once in
Settings and kept on the phone. Every change is saved on the phone first and synced when there is signal.

## Credits

Exercise names, muscles, photos and step-by-step instructions: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense),
pinned to one commit. Fonts: Barlow and Barlow Condensed (SIL Open Font License), from Google Fonts.

## Deploying

Bump `CACHE` in `sw.js` on every change, or installed phones keep the old copy. Run `tools/privacy_scan.py`
(in the private project) before every push: nothing personal goes in this repository.
