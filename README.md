# Human written preamble
this is generated purely from vibes, slight tweaks from human mostly AI slop. 

I don't know psychophysics. I am not an expert. 
this is to play around and experiment. 

things may not work, may be inconsistent and more - which for a mobility aid is not good so don't trust it. 

however. it may work well enough for proof of concepts. 

*onto more manifold synthesizer things, rather than this one-off*


# try it out
https://curiosiate.github.io/earball-lab

Source: https://github.com/curiosiate/earball-lab


# Earball Lab

Earball Lab: an accessible image-to-sound test bench. A small static website for
testing one idea about turning pictures into sound.

The lab turns a virtual 360° room, a video file, a phone camera or a shared screen or
window (desktop browsers only) into sound, in the
style of The vOICe: a left-to-right sweep, with pitch for height, loudness for
brightness and stereo for column position. It compares two ways of reading the
picture:

- **Frame snapshot**: one picture per sweep, the conventional approach.
- **Live column**: each column is read from the newest frame, like a rolling shutter.
  The delay is lower, but turning while you listen bends the picture.
- **World-anchored**: each column keeps the world direction it had when the sweep
  began, so turning into the sweep finishes it sooner ("turn into the scanner"), or,
  by a setting, every sweep keeps its usual length.
- **Manual (centre slice)**: no automatic sweep; one column plays all the time and
  your own movement does the scanning, after the Manual Scan option of The vOICe
  for Windows.
- **All at once** (key `K`): no sweep at all; every column sounds together as one chord,
  panned by its place across the picture, rows as pitch and brightness as loudness,
  rebuilt from the newest picture every 20 ms, with its loudness divided by the square
  root of the columns or bands and held under a fixed ceiling so it never clips. An
  optional reduction to 16, 8 or 4 bands. It is the non-scanning end of the timing scale.

**Split-ear streams** work with any of the modes: the picture is cut down the
middle and the left half plays in the left ear while the right half plays in the right
ear, at the same time (or crossed). The halves can sweep outward from the centre
("mirrored" is another name for this), inward, or both left to right; a setting chooses
between the same column time (the whole picture in half the time) and the same sweep
time (each column twice as long). There is a centre overlap or gap, stereo within each
ear's side or a hard split, and an optional pitch offset or brighter timbre for the right
half. Two streams are scaled to be as loud as one. With split off, the audio is sample
for sample what it was before split existed. The **alternating** pattern plays the halves
in turn: the left half sweeps outward in the left ear, then the right half in the right.

Four further options, each off by default, and with all of them off the audio is sample
for sample what it was before they existed:

- **Motion layer** (key `I`): each picture is compared with the previous one moved by the
  heading change since then (heading change ÷ field of view × columns), and what changed
  beyond your own turning plays as a second layer over the main sound, as a tremolo, a
  brighter timbre or a noise texture, with a level and a threshold; "motion only" turns the
  main sound off. In the virtual room the comparison uses the 360° panorama and is exact;
  with the camera or a video it is a column shift that leaves the edges that slid in silent,
  an estimate that does not compensate tilt, walking, lens distortion or camera noise;
  with self-motion estimated from the picture, it undoes the picture's measured slide. It can announce "moving thing on the left" or "on the right", and stripes what moved in the
  rebuilt picture.
- **Foveated centre** (mild or strong): the sweep takes smaller steps near the centre and
  bigger ones at the edges, in the same sweep time; a single sweep is densest at the view
  centre, split outward, inward and alternating at the centre seam.
- **Edge emphasis**: the Sobel gradient of the brightness grid mixed with it by an amount,
  before sonifying, in every mode.

Turning is sensed with a tunable gyro (dead zone, smoothing, gain, drift zeroing) and
a turning state with hysteresis, which can restart the sweep the moment a turn starts
or reverses, from the left edge or the edge you turn toward.

**Screen or window** source and self-motion from the picture:

- **Screen or window**: a screen, a program's window or a browser tab, such as a game,
  shared through the browser's own dialog (`getDisplayMedia`, picture only, never sound).
  **Desktop browsers only**: phone and tablet browsers do not allow it, so the choice is
  hidden there and the reason is given. When sharing stops, from the browser's own
  controls or by closing the window, the lab falls back to the virtual room.
- **Crop region**, for the camera, a video or a screen: a rectangle in percent of the
  frame, stretched to fill the view, with "Whole frame" and "Centre 50%" presets.
- **Self-motion for camera, video and screen**: the gyro and turn controls (the default),
  an estimate from the picture, or none. The picture estimate is a 1-D cross-correlation
  of differenced strip profiles between frames, with parabolic sub-column refinement and
  an optional vertical pass; it moves the heading and feeds the motion layer, the turning
  state, restarts and the world-anchored mode. "Screen width in degrees" turns its slide
  into a turn, and a HUD mask leaves out fixed bands at the top and bottom. It cannot tell
  a camera pan from the whole scene moving, and parallax, HUD overlays, scene cuts and
  low texture limit it; `how-it-works.html#self-motion` explains how it works and where it
  fails.

It shows lag, coverage, refresh and resolution figures, speaks them on request, and
runs blind A/B trials whose results can be exported as CSV.

A **study mode** runs blocks of scored trials (locate, identify, point from memory,
motion direction, change detection scored as d′, and an adaptive threshold) under a chosen mode and motion: still, active self-turn, a passive
replay of one of your own recorded turns, or constant auto-turn. Trials are logged in
the browser, exported and imported as CSV, and shown per session as a progress chart
with a table and plain-language summaries. `study.html` explains the question it
serves and how to run a fair comparison.

The study follows standard psychophysics practice where a web page can: each block's
trial order comes from a logged **seed**, with targets and draws in balanced, shuffled
rounds; optional **practice trials** are never scored; a **counterbalanced plan** (ABBA,
or a balanced Latin square) steps through the conditions; a passive block can be a
**yoked replay** of an earlier active block (same seed, same per-trial turning); a sixth
task, **Threshold**, runs a 1-up/2-down staircase with a Weibull psychometric fit;
**listening checks** (an antiphase headphone check after Woods et al., 2017, a stereo
check and a saved comfortable level) are copied onto every trial; and the sound's onset
is taken from the audio clock, with the output delay logged. The progress view gives
bootstrap 95% intervals, chance levels, the criterion c, ceiling and floor notes,
learning-curve fits once there are enough sessions, and an **effective throughput** panel:
bits per trial (mutual information with the Miller–Madow correction for Identify,
log₂(range ÷ effective error) for pointing, a d′-based channel capacity for change
detection) and bits per second, beside the raw rates of the sound, withheld in words
below a minimum number of trials. `study.html` has an audit of the design and its limits.

**Gentle sound** (key `Y`) holds the volume at 40% at most, adds a soft limiter, slows
a scan faster than 1.5 s and leaves out the click. **Single stream now** (key `X`) turns
split-ear streams off at once, also mid-trial; in a study block this is recorded on the
trials it touched and never counted as a failure.

An **experience journal** (key `J`) keeps dated notes of what it felt like, with
the journal questions of the questionnaire in use, and the context (mode, split,
settings summary, session). **About you (optional)** records self-reported answers as a
dated history, so each trial is read against the answers as they were on its date. Both
stay in the profile, on the device.

The questions are not written into the page: they come from a **questionnaire file**
(`assets/questionnaires/default.json`, or one loaded for a profile), so new questions
need a file, not a change to the code. The default asks about musical training,
absolute pitch, synesthesia, neurotype, hearing, vision, the usual device and audio
output (with an optional model, and whether a Bluetooth delay is noticed), mental
imagery and its vividness; and on each journal note, overwhelm, effort, how "out
there" things sounded and confidence (1 to 5), the listening environment, and the
device and output used that time (filled in from the usual ones).

It is built for screen-reader and keyboard users first (VoiceOver, TalkBack, NVDA),
aiming at WCAG 2.2 AA.

This is an independent side project. It follows the conventions of
[The vOICe](https://www.seeingwithsound.com/), Peter Meijer's seeing-with-sound
system, and has no affiliation with it. It is a test bench, not a mobility aid.
See [Credits and prior work](#credits-and-prior-work) for where each part comes from.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | The lab itself: a compact strip of main controls, then collapsible sections (Source, Scan, Split-ear streams, Turning and gyro, Sound and image, Study, Experience journal, About you, Data and profiles), with rarely used controls behind "Show advanced settings" |
| `about.html` | What the project tests and why, in plain language |
| `how-it-works.html` | The image-to-sound mapping, the five modes, split-ear streams and the alternating pattern, all at once, the foveated centre, the motion layer, screen sharing, the crop and self-motion from the picture, edge emphasis, the timing scale, field behaviour, turn sensing and restarts, recordings and replays, what each figure means, the pitch-separation limit, raw rates against effective throughput |
| `study.html` | The study mode: the question, the two possibilities and their predictions, the six tasks, listening checks, fair comparisons, trial order, practice and breaks, counterbalancing and yoked replays, the threshold staircase, reading the progress view, change detection, the d′ formula and the criterion c, effective throughput, deciding the comparison first, a psychophysics audit, the timing columns, gentle sound and the fallback, the journal, individual differences and dated answers, writing your own questions, and the further factors (motion layer, foveated centre, edges, all at once), and games as a source of self-motion from the hands |
| `assets/questionnaires/default.json` | The default questionnaire: the questions about you and the journal questions |
| `accessibility.html` | Using the lab with VoiceOver, TalkBack and NVDA; keyboard shortcuts; sharing a screen or window with the keyboard and a screen reader; opening the lab from a web server; gentle sound, the single-stream fallback, the journal and the questions about you; profiles and switching them by keyboard; setting up the gyro; the https note for camera, gyro and screen sharing |
| `links.html` | The vOICe, background reading, related systems and reading, and accessibility resources |
| `credits.html` | Credits and prior work: every source the lab draws on (The vOICe, other sensory-substitution systems, methods), with what it takes from each |
| `assets/site.css` | Shared styles, on top of Bootstrap 5.3.3 from cdnjs |
| `assets/site.js` | Shared script: colour theme (with `window.SiteTheme` for the lab), navigation, and the lab's message when its modules cannot start |
| `assets/js/` | The lab's script, as JavaScript modules; `main.js` is the entry point (see [Developing](#developing)) |
| `tests/` | Unit tests and the browser smoke test (see [Developing](#developing)) |
| `package.json` | Marks the scripts as modules for Node's test runner; there is nothing to install |

There is no build step and no dependencies to install. Downloaded files are named
`earball-lab-…` (for example `earball-lab-profile-<name>.json` and
`earball-lab-study-<name>.csv`). Browser storage keys start `earball:` and cookie names
`earball_`.

## Running it

The lab's script is a set of JavaScript modules, and browsers do not load modules from a
page opened straight from disk (an address starting `file://`). Serve the folder with any
static web server, for example:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000/` on the same computer, or use the hosted site. Opened
from disk, the lab page says in words that it could not start and how to open it.

The camera, the phone gyro and screen sharing only work on a secure page: served over
**https**, or from **localhost**. Screen sharing works in desktop browsers only. To use them on a phone, put the folder on any static https host and
open it there. Every address in the site is relative, so it works from a subpath too, as a
GitHub Pages project site serves it (`https://<user>.github.io/earball-lab/`).

## Profiles and storage

Everything the lab remembers belongs to a named **profile**, one per person: every
control, the last preset, the theme, the advanced-settings choice, which sections are
open, the gyro drift correction, whether the first-run intro is hidden, the blind-trial
history, the study log, the turn recordings, the journal, the dated answers about you and
the questionnaire in use.
Profiles are made, renamed, duplicated, deleted and switched under "Data and
profiles", and switched from the strip at the top (key `U` moves to the menu). Nothing is
sent anywhere.

Storage is the browser's local storage, namespaced per profile:

| Key | Holds |
| --- | --- |
| `earball:profiles` | `{ schemaVersion: 1, active, list: [{ id, name, created }] }` |
| `earball:p:<id>:settings` | `{ <control id>: string or boolean, theme, gyroBias, openGroups, introSeen, gentleScanFrom, activeQuestionnaire, listenChecks, studyPlan }` |
| `earball:p:<id>:trials` | blind-trial history |
| `earball:p:<id>:study` | study log rows |
| `earball:p:<id>:recs` | turn recordings |
| `earball:p:<id>:answers` | dated answers about the person: `[{ time, q, value, pns, qid, qver }]` |
| `earball:p:<id>:journal` | journal notes, each with `answers: { <question id>: { value, pns, qid, qver, time } }` |
| `earball:p:<id>:questionnaires` | every questionnaire the profile has used, in the file format |
| `earball:p:<id>:yokes` | the last 30 active blocks kept for yoked replays: `[{ id, created, session, block, task, seed, n, practice, k, mode_choice, trials: [{ trial, practice, samples: [[ms, hundredths of a degree]] }] }]` |

`activeQuestionnaire` is `"<id>@<version>"` of one in that list; without it the default
is in use. In an answer, `q` is the question id, `value` the answer (a code, a list of
codes, a number or text; `null` when not answered or when `pns`, prefer not to say, is
true), and `qid` and `qver` the questionnaire id and version it was given in.

There is one schema, version 1, this shape. The first run makes an empty profile named
Default.

If local storage is unavailable or throws, the profile list and each profile's settings
go into cookies (`earball_…`, only values that differ from the starting ones), and the
history, study log and recordings stay in memory until the page closes. If cookies are
blocked too, everything stays in memory. A notice on the page says which applies. Every
storage access is wrapped in `try`/`catch`.

### Profile files (JSON)

"Export this profile" and "Export all profiles" save:

```json
{
  "format": "earball-lab-profiles",
  "schemaVersion": 1,
  "exported": "2026-12-19T10:00:00.000Z",
  "profiles": [
    {
      "id": "p…", "name": "Default", "created": "…",
      "settings": { "scanT": "1", "modeLive": true, "split": false, "theme": "dark", "gyroBias": 0.4, "…": "…" },
      "trials": [ { "session": "…", "time": "…", "truth": "live", "guess": "frame", "correct": false, "…": "…" } ],
      "studyLog": [ { "time": "…", "session": 1, "task": "locate", "mode": "live", "motion": "active", "…": "…" } ],
      "recordings": [ { "id": "r…", "name": "Turn 1", "dur": 4200, "samples": [[0, 0], [30, 12]] } ],
      "questionnaire": { "format": "earball-questionnaire", "id": "earball-default", "version": "1", "…": "…" },
      "questionnaires": [ { "format": "earball-questionnaire", "id": "earball-default", "version": "1", "…": "…" } ],
      "answers": [ { "time": "2026-12-01T10:00:00.000Z", "q": "music", "value": "some", "pns": false,
                     "qid": "earball-default", "qver": "1" },
                   { "time": "2026-12-01T10:00:00.000Z", "q": "hearing", "value": null, "pns": true,
                     "qid": "earball-default", "qver": "1" } ],
      "journal": [ { "id": "j…", "time": "…", "edited": null, "text": "…",
                     "answers": { "overwhelm": { "value": 3, "pns": false, "qid": "earball-default", "qver": "1", "time": "…" } },
                     "mode": "live", "split": true, "gentle": false,
                     "fallback": false, "settings": "live column, split on, outward, …",
                     "session": "…", "studySession": 2, "block": 1 } ]
    }
  ]
}
```

`settings` holds every control's value by element id (booleans for tick boxes and mode
buttons, strings otherwise), plus `theme` (`auto`, `light` or `dark`), `gyroBias` (degrees
per second), `openGroups`, `introSeen` and `gentleScanFrom` (the scan time gentle sound
will put back), and `activeQuestionnaire`, `listenChecks` (`{ hp, stereo: { time, correct,
of, passed }, level: { time, vol, gentle } }`) and `studyPlan` (`{ id, created, factor, design,
rows, step }`). A profile also exports `yokes`, merged by id. Study rows use the CSV column names.
`questionnaire` is the one in use and `questionnaires` every one the profile has used; on
import each is validated exactly as a file loaded by hand, and one that fails is left out
and counted. Answers and journal answers are checked for their plain shape (codes, a
number, text, a list of codes). Import checks the
format (`earball-lab-profiles`) and `schemaVersion` (version 1 is read; any other is refused), keeps only known settings with
valid values (menu choices must exist; numbers are clamped to the control's range), and
keeps only readable records. **Merge** adds profiles that are new, and adds new records
to a profile with the same id, keeping its settings; **Replace** removes every profile
first. The result is reported in words. The CSV exports hold the profile in use.

The further options are ordinary controls in `settings`, added to the same schema version 1:
`modeChord` (the all-at-once mode button), `mlayer`, `mlStyle` (`trem`, `bright`, `noise`),
`mlLevel`, `mlThresh`, `mlOnly`, `mlSay`, `fovea` (`uniform`, `mild`, `strong`),
`chordBands` (`all`, `16`, `8`, `4`), `edges`, `edgeAmt`, `blindChord`, `splitPat` may be
`alternate`, and the study's `stMLayer`, `stFovea`, `stEdges` (`off`, `on`, `random`) and
`progFactor`.

### Study log CSV

One row per trial. Besides the earlier columns, `fallback` (the single-stream fallback
was in force), `gentle`, and for change detection `change_kind` (none, appear, vanish,
move), `change_answer` (none, unsure, appear, vanish, move) and `sdt` (hit, miss, fa,
cr), and `motion_layer`, `edges` (true or false), `fovea` (uniform, mild, strong), the
block's choices `motion_layer_choice`, `fovea_choice`, `edges_choice` (off, on, random) and
`split_pattern`; rows from before these columns existed leave them empty. Further columns
for reanalysis: `practice`, `seed`, `trial_index`, `start_heading_deg`, `target_az_deg`,
`probe_az_deg`, `probe_moved_to_deg`, `probe_present`, `ball_dir`, `level_deg`,
`stair_reversals`, `freq_lo_hz`, `freq_hi_hz`, `col_time_ms`, `sweep_s`, `raw_px_s`,
`pitch_limit_rows`, `onset_audio_s`, `onset_method`, `out_latency_ms`, `base_latency_ms`,
`sample_rate`, `rt_onset_ms`, `listen_ms`, `trial_ms`, `volume_pct`, `hp_check`,
`hp_check_correct`, `hp_check_time`, `stereo_check`, `stereo_check_time`,
`comfort_volume_pct`, `session_min`, `yoked_from`, `plan_id`, `plan_step`, `motion_estimate`
(the self-motion source: room, gyro, picture or none) and `crop_pct` (the crop as left;top;width;height
in percent, empty when off or in the room) (explained on
`study.html`). "Download throughput (CSV)" saves one row per task, mode, motion and session
(and `all` sessions): the status and the reason in words when withheld, bits per trial with
its 95% interval, the uncorrected estimate, the maximum, bits per listening and per total
second, the mean times, the raw rates, and d′, c or the circular SD where they apply. The blind-trial
CSV adds `all_at_once_in_pool`, `motion_layer`, `fovea`, `edges`, `split_pattern`,
`motion_estimate` and `crop_pct`. A
download adds one column per question about you, `q_<id>`: the questions in use, then any
other question with an answer on record (so a question no longer asked keeps its column).
Each holds the answer as it was on that trial's date: a code, codes joined by `;`, a
number, text, `pns`, or empty for not answered. These are worked out from the dated
history and are ignored on import. Change detection is scored as d′ = z(H) − z(F), with
H = (hits + 0.5) / (change trials + 1) and F = (false alarms + 0.5) / (catch trials + 1).
The journal downloads as CSV or JSON from its own section. Its CSV has one column per
journal question, `q_<id>`, over every questionnaire version used in the notes, then the
answers about you as they were on the note's date (`q_<id>` for each profile question
not already a column).

### Questionnaire files (JSON)

```json
{ "format": "earball-questionnaire", "schemaVersion": 1, "id": "my-questions",
  "title": "My questions", "version": "2", "language": "en",
  "sections": [ { "target": "profile", "title": "Setup", "questions": [
    { "id": "device", "label": "Device", "type": "single", "options": [ { "value": "phone", "label": "Phone" } ] } ] } ] }
```

Section `target` is `profile` (dated answers about the person) or `journal` (asked on each
note). Question types: `single`, `multiple` (both with `options` of `{ value, label }`),
`scale` (`min`, `max`, `step`, `minLabel`, `maxLabel`; at most 11 points), `yesno`, `text`
and `longtext` (`maxLength`), `number` (`unit`, `min`, `max`, `step`), `date` and `time`.
Every question has a stable lowercase `id`, a `label`, optional `short` and `help`,
`preferNotToSay` (default true), an optional `showIf` (`{ question, equals }`, on an
earlier choice, yes or no, or scale question with the same target) and, for journal
questions, an optional `defaultFrom` (a profile question of the same type). Validation is
strict: unknown fields and types are refused; a file is at most 256 KB, 20 sections, 200
questions, 30 options per question; labels at most 300 characters, help 1000; control
characters and direction overrides are refused. All text is shown with `textContent`,
never as markup. `study.html#write-questions` has the rules in full.

## Keyboard shortcuts

Letter keys act only when focus is not in a text box, number box, slider or menu, and
never with Ctrl, Alt or Command.

| Key | Action |
| --- | --- |
| `S` | Start or stop the sound |
| `T` | Sound check |
| `D` | Describe now (speak the current figures, including the split state) |
| `M` | Switch between frame and live |
| `W` | World-anchored sweep on or off |
| `V` | Manual (centre slice) on or off |
| `K` | All at once on or off; in a blind trial that may play it, the guess |
| `I` | Motion layer on or off |
| `H` | Split-ear streams on or off |
| `O` | Next split pattern: outward, inward, parallel, alternating |
| `X` | Single stream now: split off at once |
| `Y` | Gentle sound on or off |
| `J` | Open the journal at a new note |
| `U` | Move to the profile menu |
| `R` | Restart the sweep on a turn, on or off |
| `E` | Restarted sweeps start from the left edge or the edge you turn toward |
| `Z` | Zero gyro drift |
| `B` | New blind trial |
| `F` / `L` / `A` / `G` / `K` | Guess frame, live, world-anchored, manual or all at once |
| `C` | Start or stop recording your turn |
| `P` | Replay the chosen recording, or stop it |
| `N` / `Q` | Study: next trial / repeat the prompt |
| `1` to `7`, `Enter` | Study: answer (objects; 1 left and 2 right; 1 to 5 in change detection); confirm facing |
| Left / Right arrow | Turn while held |
| Up / Down, Page Up / Page Down, Home | Turn 15° or 45°, or face the pole, when the view has focus |
| `?` | Show the shortcuts list |
| `Esc` | Hide the first-run intro, when focus is in it |

## Developing

There is no build step: edit the files and reload the page from a local server.

### The modules

`index.html` holds the lab's markup and loads one script, `assets/js/main.js`, as a module.
Each module starts with a comment saying what it owns.

| Module | What it owns |
| --- | --- |
| `main.js` | The entry point: wires the controls, applies the active profile, loads the default questions and starts the loop |
| `loop.js` | The main loop: each frame from source to grid to audio, and the drawing |
| `synth.js` | `ScanSynth`, which turns grids into samples in every mode; no page access, shared by both engines |
| `worklet.js` | The AudioWorklet processor; imports `synth.js` and is loaded with `audioWorklet.addModule` |
| `engine.js` | The audio engine, the ScriptProcessor fallback, the volume in use and the sound check |
| `scene.js`, `source.js` | The virtual room and the ball; the room, camera, video or shared screen as the source, and the crop |
| `motion.js` | Heading, gyro, the picture estimate's share of the turn, the self-motion source in force, the turning state with hysteresis, and driven heading for replays |
| `imager.js` | The brightness grid, edge emphasis, the motion layer's residual, and `PictureShift`, which runs the picture estimate on each new frame |
| `shift.js` | The picture-shift estimator itself: pure arithmetic on brightness grids, with no page access |
| `scanner.js` | The scan parameters: modes, field and narrowing, split, foveation, restarts |
| `heard.js`, `stats.js` | The heard picture and the overlays; the measurements and the stats grid |
| `blind.js`, `recordings.js` | Blind A/B trials and their history; turn recordings |
| `profiles.js` | Storage with the cookie and memory fallbacks, profiles, profile files, settings |
| `questionnaire.js`, `questionnaire-ui.js`, `answers.js`, `journal.js` | Questionnaire files and their validation; the forms; dated answers about you; the journal |
| `presets.js` | Presets and the settings reset |
| `study/` | `tasks.js` (blocks and trials), `design.js` (seeded order, balanced draws, Latin squares), `staircase.js`, `plan.js` (counterbalancing), `log.js`, `progress.js`, `statistics.js`, `throughput.js`, `yokes.js`, `checks.js` (listening checks), `names.js` |
| `ui/` | `announce.js`, `describe.js` (Describe now), `shortcuts.js` (keys), `actions.js` (what the keys and strip do), `settings.js` (slider values, advanced settings, theme and sections), `profiles.js`, `view.js`, `firstrun.js` |

Every address is relative: the modules import each other by relative paths, and the
worklet and the default questionnaire are found from the module's own address
(`new URL('./worklet.js', import.meta.url)`), so the site works from any folder.

The script sets no globals of its own. It reads `window.SiteTheme` from `assets/site.js`
to apply a profile's theme, and marks the page with `data-lab-ready` once it has started,
which `assets/site.js` checks before showing its "could not start" message. With
`?selftest` in the address it also sets `window.earballLabTest`, the parts an automated check
reads; the browser tests use it.

### Tests

The unit tests need only Node 18 or newer, with nothing to install and no network. From
the repository folder:

```sh
node --test
```

They cover the throughput maths, d′ and the criterion, the Miller–Madow correction,
circular error bits, the staircase on a simulated observer and the psychometric fit,
questionnaire validation (including files meant to break or abuse the page), profile
export and import (and the cookie fallback), the CSV formats, the seeded trial order and
its balance, the foveation warp, and the picture-shift estimator (known shifts recovered,
noise, a HUD overlay and a featureless picture). They load the real modules with a small stand-in for
the page, built from the controls in `index.html` (`tests/helpers/fake-dom.js`).

The browser smoke test is optional:

```sh
node tests/browser/smoke.js
```

It uses a locally installed Chrome or Chromium in headless mode, found on `PATH` or
through the `CHROME_PATH` environment variable, and skips itself when there is none. It
serves the folder from a local server, at the root and under `/earball-lab/`, and checks
that every page returns 200 and loads with no console error, that the sound starts in both
the AudioWorklet and the ScriptProcessor engine, that the ball circles past 360°, and that
the lab opened from `file://` says why it cannot start. Requests that would leave the
local server, such as Bootstrap's stylesheet, are answered with an empty file, so it needs
no network either.

The screen-capture test is optional in the same way:

```sh
node tests/browser/capture.js
```

It replaces the browser's screen picker with a canvas stream of a known picture: a texture
scrolling left at a fixed speed, a still blue band at the top and bottom, and a dot that
moves on its own. It checks that the Screen or window source starts from its button and
asks for the picture only, that the "Centre 50%" crop applies (the bands leave the view),
that with self-motion estimated from the picture the turn rate matches the scroll within
10%, that the motion layer keeps the dot's residual while cancelling the scroll, and that
stopping the shared track falls back to the virtual room. It skips itself without Chrome.

## Credits and prior work

Most of what the lab does comes from earlier work. `credits.html` lists every source with
full references and links; in short:

- **The vOICe** (Peter Meijer): the mapping itself, a left-to-right scan that starts with
  a click, height as pitch on an exponential scale, brightness as loudness and stereo by
  column. The defaults are The vOICe's: one image a second, 500 Hz to 5 kHz and 64 rows,
  as its documentation gives them, and the 64 × 64 grid of P. B. L. Meijer, "An
  experimental system for auditory image representations", *IEEE Transactions on
  Biomedical Engineering* 39(2), 112–121, 1992, [doi.org/10.1109/10.121642](https://doi.org/10.1109/10.121642)
  (The vOICe for Windows itself uses 176 columns by default). The pitch-separation limit,
  about 1 + (fh − fl) × column time ÷ 2 rows, is that paper's cross-talk criterion,
  which rests on the time–frequency trade-off (Gabor, 1946). The manual mode follows
  The vOICe's Manual Scan, and right-to-left sweeps its optional right-to-left scanning.
- **Other systems**: the PSVA (Capelle, Trullemans, Arno and Veraart, 1998) for the denser
  centre, edge detection and the all-at-once sound; The Vibe (Hanneton, Auvray and Durette,
  2010) for the all-at-once mode; frame differencing for motion (Ambard, Benezeth and
  Pfister, 2015).
- **The study**: active against yoked passive motion (Held and Hein, 1963); distal
  attribution (Auvray, Hanneton, Lenay and O'Regan, 2005, after Bach-y-Rita and
  colleagues' tactile work, 1969); d′ and c (Green and Swets, 1966; Macmillan and
  Creelman, 2005) with the log-linear correction (Hautus, 1995); mutual information and
  channel capacity (Shannon, 1948), information transfer from a confusion matrix (Miller
  and Nicely, 1955) and the Miller–Madow correction (Miller, 1955); the circular standard
  deviation (Mardia and Jupp, 1999); the 1-up/2-down staircase (Levitt, 1971) and the
  Weibull fit (Weibull, 1951; Wichmann and Hill, 2001); the bootstrap (Efron, 1979);
  exponential learning curves (Heathcote, Brown and Mewhort, 2000); the balanced Latin
  square (Williams, 1949); the headphone check (Woods, Siegel, Traer and McDermott, 2017);
  and the context for low throughput (Zheng and Meister, 2025).

No code or text was copied from these sources; each module names what it implements in a
short comment.

## License

The code is released under the [MIT License](LICENSE). The written pages and documentation are released under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Bootstrap, loaded from a CDN, is under its own MIT License.
