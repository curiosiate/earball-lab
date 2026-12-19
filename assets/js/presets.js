/* Presets and the settings reset. */

import { Engine, setVol } from './engine.js';
import { Journal } from './journal.js';
import { Motion } from './motion.js';
import { Profiles, Settings } from './profiles.js';
import { Restart, Scanner } from './scanner.js';
import { $ } from './util.js';
import { Progress } from './study/progress.js';
import { Study } from './study/tasks.js';
import { lockModeRadios, MODE_RADIO, updateSplitState } from './ui/actions.js';
import { Announce } from './ui/announce.js';
import { applyAdvanced, setField, syncOutputs } from './ui/settings.js';

/* Every preset sets split-ear streams too: off, except the split presets. Every preset also
   sets the motion layer, the foveated centre and edge emphasis (NEW_OFF: off, unless it is
   the preset that shows one of them). */
const NEW_OFF = { mlayer: false, mlOnly: false, fovea: 'uniform', edges: false };
// Each preset: its name, what it does in words, the control values it sets, and its scan mode.
export const PRESETS = {
  classic: { name: 'Classic', said: '1 second sweep, 64 by 64, 500 to 5000 hertz, full field kept fixed, no auto-turn',
    values: { split: false, scanT: 1, res: '64x64', fl: 500, fh: 5000, width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false } },
  fast: { name: 'Fast narrow', said: 'half-second full-field time with a fixed 30 percent field, so each sweep takes about 0.15 seconds',
    values: { split: false, scanT: 0.5, res: '64x64', fl: 500, fh: 5000, width: 30, fieldMode: 'fixed' } },
  narrowing: { name: 'Narrow while turning', said: 'live column mode, full field when still, narrowing toward 15 percent as you turn faster, reaching it at 120 degrees per second. Turn with the arrow keys or the gyro',
    values: { split: false, scanT: 1, res: '64x64', width: 100, fieldMode: 'narrow', minWidth: 15, fullSpeed: 120, autoMode: 'off', restartTurn: false }, mode: 'live' },
  turning: { name: 'Turning test', said: 'live column mode, auto-turn at minus 66 degrees per second, against the sweep, 1 second sweep, field fixed',
    values: { split: false, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'const', autoSpeed: -66, restartTurn: false }, mode: 'live' },
  into: { name: 'Turn into the scanner', said: 'world-anchored mode, field fixed, restart on turn from the edge you turn toward, 1 second sweep, auto-turn off. Turn with the arrow keys or the gyro: each turn starts a sweep on that side, and turning into it finishes the sweep sooner',
    values: { split: false, scanT: 1, res: '64x64', width: 100, fieldMode: 'restart', autoMode: 'off', restartTurn: true, startSide: 'toward', restartGap: 400, anchorEnd: 'edge' }, mode: 'anchor' },
  steady: { name: 'Anchored, steady rhythm', said: 'world-anchored mode, every sweep one second long over the directions it started on, field fixed, no restarts. Turn and listen: the directions stay put in the room while the rhythm stays steady',
    values: { split: false, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false, anchorEnd: 'fixed', anchorLead: true }, mode: 'anchor' },
  reversal: { name: 'Restart on reversal', said: 'live column mode, field fixed, auto-turn back and forth up to 66 degrees per second, restarting the sweep from the left edge each time a turn starts or reverses',
    values: { split: false, scanT: 1, res: '64x64', width: 100, fieldMode: 'restart', autoMode: 'sweep', autoSpeed: 66, sweepAmp: 45, restartTurn: true, startSide: 'left', restartGap: 400 }, mode: 'live' },
  splitOut: { name: 'Split, outward', said: 'split-ear streams, outward from the centre, frame snapshot, 1 second full-field time, so each half takes half a second and the whole picture is heard twice a second, same sound in both ears, field fixed, no auto-turn',
    values: { split: true, splitPat: 'outward', splitTime: 'half', splitCross: false, splitStereo: 'half', splitTell: 'none', splitOv: 0, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'frame' },
  splitFast: { name: 'Split, parallel, fast', said: 'split-ear streams, both halves sweeping left to right, live column, half-second full-field time, so each half takes a quarter second, the right half pitched 3 semitones higher to tell them apart, field fixed, no auto-turn',
    values: { split: true, splitPat: 'parallel', splitTime: 'half', splitCross: false, splitStereo: 'half', splitTell: 'pitch', splitSemi: 3, splitOv: 0, scanT: 0.5, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'live' },
  motion: { name: 'Motion layer', said: 'live column with the motion layer on as a tremolo at 60 percent, the moving ball in the room, and a slow auto-turn at plus 20 degrees per second. The room sliding past is not heard in the layer; the ball is. Press I to switch the layer off and on',
    values: { split: false, mlayer: true, mlStyle: 'trem', mlLevel: 60, mlThresh: 10, mlOnly: false, moving: true, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'const', autoSpeed: 20, restartTurn: false }, mode: 'live' },
  fovSplit: { name: 'Foveated split', said: 'split-ear streams, outward from the centre, with a strong foveated centre: each half takes small, slow steps near the centre and big steps at its edge, frame snapshot, 1 second full-field time, no auto-turn',
    values: { split: true, fovea: 'strong', splitPat: 'outward', splitTime: 'half', splitCross: false, splitStereo: 'half', splitTell: 'none', splitOv: 0, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'frame' },
  chord: { name: 'All at once', said: 'no sweep: the whole picture sounds together as one chord, panned by place, in 16 bands, field fixed, no auto-turn. Turn with the arrow keys and listen to the chord shift',
    values: { split: false, chordBands: '16', res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'chord' },
  altSplit: { name: 'Alternating split', said: 'split-ear streams taking turns: the left half sweeps outward in the left ear, then the right half in the right ear, live column, 1 second for both, no auto-turn',
    values: { split: true, splitPat: 'alternate', splitTime: 'half', splitCross: false, splitStereo: 'half', splitTell: 'none', splitOv: 0, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'live' },
  edges: { name: 'Edges', said: 'frame snapshot with edge emphasis at 70 percent, so outlines are louder than flat areas, 1 second sweep, no auto-turn',
    values: { split: false, edges: true, edgeAmt: 70, scanT: 1, res: '64x64', width: 100, fieldMode: 'fixed', autoMode: 'off', restartTurn: false }, mode: 'frame' }
};
// Applies a preset by its key in PRESETS, says what it set, and remembers it as the last preset.
export function applyPreset(key) {
  const pr = PRESETS[key]; if (!pr) return;
  setField($('presetSel'), key);
  const values = { ...NEW_OFF, ...pr.values };
  for (const id in values) {
    if (id === 'split' && $('split').disabled) continue;
    setField($(id), values[id]);
  }
  let modeNote = '';
  if (pr.mode) {
    if (Scanner.blind) modeNote = ' The scan mode stays hidden until you guess.';
    else setField($(MODE_RADIO[pr.mode]), true);
  }
  syncOutputs(); setVol(); Restart.syncDir(); updateSplitState();
  Announce.say(`Preset ${pr.name} applied: ${pr.said}.${modeNote}`, 'settings', true);
}
// "Reset this profile's settings": every control back to its starting value, after asking.
export function resetSettings() {
  if (Study.running) { Announce.say('Stop the study block first: resetting would change its settings mid-block.', 'settings', true); return; }
  if (!confirm(`Put every control of the profile "${Profiles.active().name}" back to its starting value? Its trial history, study log and recordings are kept.`)) return;
  // The theme, which groups are open, the intro choice and the questions in use are kept; every control and the gyro drift go back.
  const keep = {};
  for (const k of ['theme', 'openGroups', 'introSeen', 'activeQuestionnaire', 'listenChecks', 'studyPlan']) if (Profiles.cur[k] != null) keep[k] = Profiles.cur[k];
  Profiles.cur = keep; Profiles.saveCur();
  Settings.load();
  Motion.reset(); Motion.gyro.bias = 0; Scanner.last = '';
  syncOutputs(); setVol(); Engine.route(); Restart.syncDir(); applyAdvanced(); updateSplitState(); lockModeRadios();
  Progress.syncTraitMenu(); Progress.render(); Journal.render();
  Announce.say('Settings reset to their starting values.', 'settings', true);
}
