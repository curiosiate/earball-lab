/* Study blocks and trials: reading the block settings, the seeded trial list, each task's
   prompt, answer and score (locate, identify, imagery, motion direction, change detection
   and the threshold staircase), the sound's onset, breaks, and the row logged per trial. */

import { Blind } from '../blind.js';
import { Engine, gentleOn, setVol, volUsed } from '../engine.js';
import { Drive, Motion, selfMotion, unwrapTo } from '../motion.js';
import { Settings } from '../profiles.js';
import { Recs } from '../recordings.js';
import { MODE_NAMES, noSweep, Scanner } from '../scanner.js';
import { Scene } from '../scene.js';
import { cropLog, Source } from '../source.js';
import { splitFigures } from '../stats.js';
import { $, cap1, relAz, secondsWords, wrap360 } from '../util.js';
import { Checks } from './checks.js';
import { Design, seededRng } from './design.js';
import { StudyLog } from './log.js';
import { CHANGE_NAMES, CHANGE_POST, CHANGE_PRE, ERROR_TASKS, FACTORS, MOTION_NAMES, TASK_NAMES } from './names.js';
import { Plan } from './plan.js';
import { Progress } from './progress.js';
import { Stair } from './staircase.js';
import { Yokes } from './yokes.js';
import { lockModeRadios, toggleSound } from '../ui/actions.js';
import { Announce, note, setMsg } from '../ui/announce.js';
import { userTurnAt } from '../ui/shortcuts.js';

// The block settings, disabled while a block runs.
const STUDY_FIELDS = ['stMode', 'stMotion', 'stTask', 'stRec', 'stSpeed', 'stN', 'stK', 'stLimit', 'stSplit', 'stMLayer', 'stFovea', 'stEdges', 'stPractice', 'stBreak', 'stSeed'];

/* A block is N trials of one task under one scan mode (or a blind draw) and one motion
   condition. Each trial starts facing a random direction (Identify: facing the target),
   so knowing the room's layout gives nothing away, and the pictures, the heading and
   "Face the pole" are withheld while the block runs. Phases: listen (imagery only: the
   sound runs, no answer yet), answer, feedback (scored, waiting for Next). */
export const Study = {
  // split: this trial's split-ear setting (null when no block runs).
  // probe: azimuth of the change-detection object while it is in the room (null when absent).
  // fallback: the single-stream fallback was used in this block, so split stays off.
  // f: this trial's other factors, { mlayer, fovea, edges }, each true or false ({} with no block).
  // plan: the block's trial list, drawn from its seed before the first trial ({ practice, scored }).
  // stair: the threshold task's staircase. paths: an active block's turning, trial by trial.
  // awaitOnset: the trial whose sound onset is not yet known.
  running: false, mode: null, split: null, blind: false, muted: false, ball: null, ballOn: null, probe: null, fallback: false, offer: null, f: {},
  cfg: null, session: 0, block: 0, i: 0, phase: 'idle', trial: null, timer: 0, prompt: '',
  turnText: '', turnTextAt: 0, plan: null, stair: null, paths: [], awaitOnset: null, sessionT0: 0, fatigueAt: 30, breakAt: 0,
  hidesHeading() { return this.running; },
  readCfg() {
    const int = (id, lo, hi, d) => { const v = Math.round(Number($(id).value)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
    const recVal = $('stRec').value, yoke = recVal.startsWith('y:') ? Yokes.get(recVal.slice(2)) : null;
    return { mode: $('stMode').value, motion: $('stMotion').value, task: $('stTask').value, rec: yoke ? null : Recs.get(recVal), yoke,
      speed: int('stSpeed', -240, 240, 40), n: int('stN', 1, 100, 10), k: int('stK', 1, 20, 4), limit: int('stLimit', 0, 120, 0),
      feedback: $('stFeedback').checked, split: $('stSplit').value, mlayer: $('stMLayer').value, fovea: $('stFovea').value, edges: $('stEdges').value,
      practice: int('stPractice', 0, 10, 0), brk: int('stBreak', 0, 100, 0), seedText: $('stSeed').value };
  },
  /* The block's trial list, all drawn from its seed: targets in permuted blocks of the seven
     objects (each equally often, never the same twice running), blind modes, random factors,
     change kinds (half catch trials, never more than four of one kind running), ball
     directions and threshold sides each balanced the same way, and the starting directions
     and change positions from the same seeded numbers. Practice trials draw from a stream of
     their own, so the scored list is the same with or without them. */
  buildPlan(c, seed) {
    const objs = Scene.objs.map(o => o.name), pool = c.mode === 'blind' ? Blind.pool() : [c.mode];
    const make = (n, rnd) => {
      const targets = Design.balanced(objs, n, rnd, 1), modes = Design.balanced(pool, n, rnd, 3);
      const coin = () => Design.balanced([true, false], n, rnd, 3);
      const split = c.split === 'random' ? coin() : null, f = {};
      for (const F of FACTORS) f[F.key] = c[F.key] === 'random' ? coin() : null;
      const kinds = Design.balanced(['none', 'none', 'none', 'appear', 'vanish', 'move'], n, rnd, 4, k => k === 'none');
      const present = coin(), dirs = Design.balanced([-1, 1], n, rnd, 3), sides = Design.balanced([-1, 1], n, rnd, 3);
      const out = [];
      for (let i = 0; i < n; i++) {
        const t = { target: targets[i], mode: modes[i], split: split ? split[i] : c.split === 'on', f: {}, face: rnd() * 360,
          kind: kinds[i], present: kinds[i] === 'none' ? present[i] : kinds[i] !== 'appear', off: (rnd() * 2 - 1) * 20,
          shift: (rnd() < 0.5 ? -1 : 1) * (14 + rnd() * 8), dir: dirs[i], side: sides[i] };
        for (const F of FACTORS) t.f[F.key] = f[F.key] ? f[F.key][i] : c[F.key] === 'on';
        if (Math.abs(t.off + t.shift) > 28) t.shift = -t.shift;
        out.push(t);
      }
      return out;
    };
    return { practice: make(c.practice, seededRng(seed ^ 0x5bd1e995)), scored: make(c.n, seededRng(seed)) };
  },
  async start() {
    if (this.running) return;
    const cfg = this.readCfg();
    if (Checks.busy) { note('stMsg', 'Finish the listening check first.', 'study'); return; }
    if (cfg.motion === 'replay' && !cfg.rec && !cfg.yoke) {
      note('stMsg', 'A passive replay needs a recording of your own turn, or an earlier active block. Record one under "Recordings of your turns" first, then choose it.', 'study');
      $('recBtn').focus(); return;
    }
    const seed = cfg.seedText.trim() ? Design.parseSeed(cfg.seedText) : null;
    if (cfg.seedText.trim() && seed == null) { note('stMsg', 'The seed must be a whole number from 1 to 2147483647, or left empty.', 'study'); $('stSeed').focus(); return; }
    const notes = [];
    // A yoked replay takes the trial list from the active block it replays.
    if (cfg.motion === 'replay' && cfg.yoke) {
      const y = cfg.yoke;
      if (cfg.task !== y.task) notes.push(`The task is ${TASK_NAMES[y.task]}, as in the block it replays.`);
      Object.assign(cfg, { task: y.task, n: y.n, practice: y.practice, k: y.k, seed: y.seed });
    } else cfg.yoke = null;
    if (cfg.motion !== 'replay') cfg.yoke = null;
    if (cfg.seed == null) cfg.seed = seed || Design.newSeed();
    if (cfg.task === 'threshold' && cfg.motion !== 'still') { cfg.motion = 'still'; notes.push('The threshold task always runs with the view still.'); }
    cfg.planStep = Plan.pending; Plan.pending = null;
    if (Scanner.blind) { Scanner.blind = false; Scanner.blindSplit = null; Blind.show(false); }
    if (Drive.kind) { Drive.stop(); $('recPlay').textContent = 'Replay'; }
    $('studyBox').open = true;
    if (!Engine.running) await toggleSound();
    if (!Engine.running) { note('stMsg', 'The block needs sound, and audio could not start in this browser.', 'study'); return; }
    this.cfg = cfg;
    if (!this.session) { this.session = StudyLog.nextSession(); this.sessionT0 = performance.now(); this.fatigueAt = 30; }
    this.block = StudyLog.nextBlock(this.session);
    this.plan = this.buildPlan(cfg, cfg.seed);
    this.stair = cfg.task === 'threshold' ? Stair.create() : null;
    this.running = true; this.i = 0; this.phase = 'ready'; this.fallback = false; this.paths = []; this.breakAt = 0;
    this.offer = null; $('stJournalBtn').hidden = true;
    Motion.autoOff = true; lockModeRadios();
    $('viewsHidden').hidden = false; $('viewsH').closest('section').classList.add('views-hidden');
    $('stStart').disabled = true; $('stStop').disabled = false; $('trialBox').hidden = false;
    for (const id of STUDY_FIELDS) $(id).disabled = true;
    if (!Checks.saved().hp) notes.push('No headphone check is on record in this profile; one is under Listening checks.');
    setMsg('stMsg', `Block ${this.block} of session ${this.session} running: ${this.cfgWords()}. Seed ${cfg.seed}.${notes.length ? ' ' + notes.join(' ') : ''}`);
    this.next();
  },
  cfgWords() {
    const c = this.cfg;
    return `${TASK_NAMES[c.task]}, ${c.mode === 'blind' ? 'blind mode draw' : MODE_NAMES[c.mode]}, ${MOTION_NAMES[c.motion]}` +
      (c.motion === 'replay' ? (c.yoke ? `, yoked to ${Yokes.label(c.yoke)}` : ` of "${c.rec.name}"`) : c.motion === 'const' ? ` at ${c.speed} degrees per second` : '') +
      `, split-ear streams ${{ off: 'off', on: 'on', random: 'drawn at random each trial' }[c.split]}` +
      FACTORS.filter(F => c[F.key] !== 'off').map(F => `, ${F.name} ${c[F.key] === 'on' ? 'on' : 'drawn at random each trial'}`).join('') +
      (c.practice ? `, ${c.practice} practice trial${c.practice === 1 ? '' : 's'} first` : '') +
      `, ${c.n} trial${c.n === 1 ? '' : 's'}`;
  },
  motionWords() {
    const c = this.cfg;
    return { still: 'The view stays still.', active: 'Turn as you like.', replay: 'The view turns along your recording; your own turning is ignored.',
      const: `The view turns by itself at ${Math.abs(c.speed)} degrees per second ${c.speed < 0 ? 'leftward' : 'rightward'}.` }[c.motion];
  },
  total() { return this.cfg.practice + this.cfg.n; },
  // N: the next trial, once the last one has been answered (or a break, when one is due).
  next() {
    if (!this.running) { Announce.say('No study block is running. Start one in the study panel.', 'study', true); return; }
    if (this.phase === 'listen' || this.phase === 'answer') { Announce.say('Answer this trial first, or stop the block.', 'study', true); return; }
    if (this.i >= this.total()) { this.finish(false); return; }
    const c = this.cfg, scoredNext = this.i + 1 - c.practice;
    if (c.brk && scoredNext > 1 && (scoredNext - 1) % c.brk === 0 && this.breakAt !== scoredNext) {
      this.breakAt = scoredNext; this.phase = 'break'; this.trial = null;
      Drive.stop(); this.muted = true; setVol(); this.ball = null; this.ballOn = false; this.probe = null;
      this.showControls('none');
      this.prompt = `Break: ${scoredNext - 1} of ${c.n} trials done. The sound is off. Rest as long as you like, then press N or Next trial.`;
      $('stPrompt').textContent = this.prompt; $('stResult').hidden = true; $('stNext').textContent = 'Next trial'; $('stNext').hidden = false; $('stNext').focus();
      Announce.say(this.prompt, 'study', true);
      return;
    }
    this.i++;
    const task = c.task, now = performance.now(), practice = this.i <= c.practice, n = practice ? this.i : this.i - c.practice;
    const spec = (practice ? this.plan.practice : this.plan.scored)[n - 1];
    const tr = this.trial = { n, practice, spec, task, t0: now, scans: 0, answerFrom: now, turnFrom: Motion.uyaw, index: this.i };
    tr.mode = spec.mode;
    tr.target = Scene.objs.find(o => o.name === spec.target);
    tr.face = task === 'identify' ? tr.target.az : spec.face;
    if (task === 'threshold') {
      // Practice trials use the starting offset and leave the staircase alone.
      tr.level = practice ? Stair.START : this.stair.level; tr.side = spec.side;
      tr.face = wrap360(tr.target.az - tr.side * tr.level);
    }
    this.mode = tr.mode; this.blind = c.mode === 'blind';
    // A block whose single-stream fallback was used stays a single stream; the plan is still logged.
    tr.split = spec.split; this.split = this.fallback ? false : tr.split;
    tr.fallback = this.fallback;
    tr.f = { ...spec.f }; this.f = tr.f;
    this.muted = false; setVol();
    this.ballOn = task === 'motion'; this.ball = null; this.probe = null;
    if (task === 'change') {
      // Half the trials are catch trials where nothing changes; the rest split evenly between
      // appear, vanish and move. The object sits within 20 degrees of the starting direction;
      // a move shifts it 14 to 22 degrees, staying inside the 66 degree view.
      tr.kind = spec.kind;
      tr.probeAz = wrap360(tr.face + spec.off); tr.probeAz2 = wrap360(tr.face + spec.off + spec.shift);
      tr.present = spec.present;
      this.probe = tr.present ? tr.probeAz : null;
      tr.target = { name: tr.kind };
    }
    this.setMotion(unwrapTo(tr.face));
    tr.turnFrom = Motion.uyaw; tr.base = Motion.uyaw;
    if (c.motion === 'active') tr.path = [[0, 0]];
    // The new mode, if any, and a fresh sweep from the trial's first moment.
    Scanner.push(); Engine.restart(0);
    // The sound's onset comes from the audio clock with the first sweep (or block of all at
    // once); the manual mode's sound never stops, so its onset is now plus the output delay.
    tr.ctxAt = Engine.ctx ? Engine.ctx.currentTime : null;
    if (tr.mode === 'manual') { tr.onset = now + Engine.outLatency(); tr.onsetMethod = 'continuous sound: page clock plus reported latency'; this.awaitOnset = null; }
    else this.awaitOnset = tr;
    if (task === 'motion') {
      tr.dir = spec.dir;
      const t0 = now / 1000 + 0.5, dur = 90 / 40, from = tr.face;
      this.ball = t => { const s = t - t0; return s < 0 || s > dur ? null : wrap360(from + tr.dir * (-45 + 40 * s)); };
    }
    this.showControls(task === 'locate' || task === 'imagery' ? 'face' : task === 'identify' ? 'ident' : task === 'change' ? 'change' : 'dir');
    const head = practice ? `Practice trial ${n} of ${c.practice}, not scored.` : `Trial ${n} of ${c.n}.`;
    const lim = c.limit ? ` You have ${c.limit} seconds to answer.` : '';
    let focus;
    if (task === 'locate') {
      const active = c.motion === 'active';
      $('answerTurn').hidden = !active; $('answerTurnHelp').hidden = !active;
      this.prompt = active
        ? `${head} Find the ${tr.target.name}: turn to face it, then press Enter. Or type its bearing from straight ahead.${lim}`
        : `${head} Where is the ${tr.target.name}? ${this.motionWords()} Press Enter when it is straight ahead, or type its bearing from straight ahead first.${lim}`;
      focus = active ? $('answerTurn') : $('stBearing');
      this.beginAnswer(now);
    } else if (task === 'identify') {
      this.prompt = `${head} Which object is straight ahead? ${this.motionWords()} Choose it from the list, or press 1 to 7.${lim}`;
      focus = $('stIdentList').querySelector('button');
      this.beginAnswer(now);
    } else if (task === 'imagery') {
      $('answerTurn').hidden = false; $('answerTurnHelp').hidden = false;
      const sweeps = noSweep(tr.mode) && !this.blind ? `${c.k} scan times` : `${c.k} sweep${c.k === 1 ? '' : 's'}`;
      this.prompt = `${head} Memory test. Listen for ${sweeps}. ${this.motionWords()} Then the sound stops and you will be asked to face one object from memory.`;
      this.phase = 'listen'; focus = $('answerTurn');
    } else if (task === 'change') {
      const unit = noSweep(tr.mode) && !this.blind ? 'scan time' : 'sweep';
      this.prompt = `${head} Change detection. Listen. After ${CHANGE_PRE} ${unit}s, something in front of you may appear, vanish or move, or nothing may change. ${this.motionWords()} After ${CHANGE_POST} more ${unit}s you will be asked.`;
      this.phase = 'listen'; tr.scans = 0; focus = $('trialH');
      for (const b of document.querySelectorAll('#stChangeBox button')) b.disabled = true;
    } else if (task === 'threshold') {
      this.prompt = `${head} Is the ${tr.target.name} to the left or to the right of straight ahead? ${this.motionWords()} Press 1 for left, 2 for right.${lim}`;
      focus = $('stLeft');
      this.beginAnswer(now);
    } else {
      this.prompt = `${head} A ball will cross in front of you in half a second. ${this.motionWords()} Did it move left or right? Press 1 for left, 2 for right.${lim}`;
      focus = $('stLeft');
      this.beginAnswer(now + 500);
    }
    // A long session: say so once every 30 minutes, without stopping anything.
    const mins = (now - this.sessionT0) / 60000;
    if (mins >= this.fatigueAt) {
      this.fatigueAt = (Math.floor(mins / 30) + 1) * 30;
      this.prompt += ` You have been running study blocks for ${Math.floor(mins)} minutes; a short break helps keep sessions comparable.`;
    }
    $('stPrompt').textContent = this.prompt; $('stResult').hidden = true; $('stNext').hidden = true;
    if (focus) focus.focus();
    Announce.say(this.prompt, 'study', true);
  },
  /* The first audio event of the trial gives its onset: the audio clock time of that block,
     mapped to the page clock by the output timestamp (which already counts the output delay)
     or, without one, by the audio clock now plus the reported output delay. Events made
     before the trial began are skipped. */
  markOnset(ev) {
    const tr = this.awaitOnset;
    if (!tr || tr !== this.trial) { this.awaitOnset = null; return; }
    if (!ev || !(ev.type === 'scan' || ev.type === 'chord') || !Number.isFinite(ev.t)) return;
    if (tr.ctxAt != null && ev.t < tr.ctxAt - 0.003) return;
    const ctx = Engine.ctx, now = performance.now();
    let ts = null; try { ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null; } catch (e) {}
    tr.onsetAudio = ev.t;
    if (ts && ts.performanceTime > 0 && Number.isFinite(ts.contextTime) && ts.contextTime > 0) {
      tr.onset = ts.performanceTime + (ev.t - ts.contextTime) * 1000; tr.onsetMethod = 'audio clock, output timestamp';
    } else { tr.onset = now - (ctx.currentTime - ev.t) * 1000 + Engine.outLatency(); tr.onsetMethod = 'audio clock plus reported latency'; }
    this.awaitOnset = null;
  },
  setMotion(base) {
    const c = this.cfg, tr = this.trial;
    Drive.stop();
    if (c.motion === 'still') Drive.still(base);
    else if (c.motion === 'const') Drive.constant(base, c.speed);
    else if (c.motion === 'replay' && c.yoke) {
      // Yoked: this trial's own path from the active block; when it ends the view holds still.
      const path = tr && Yokes.path(c.yoke, tr.practice, tr.n);
      if (path) Drive.replay(path, base, false, () => Drive.still(Motion.uyaw)); else Drive.still(base);
    } else if (c.motion === 'replay') Drive.replay(c.rec, base, true);
    else { Motion.uyaw = base; Motion.yaw = wrap360(base); Motion.pending = 0; Motion.drag = 0; }
  },
  showControls(which) {
    $('stFaceBox').hidden = which !== 'face'; $('stIdentBox').hidden = which !== 'ident'; $('stDirBox').hidden = which !== 'dir';
    $('stChangeBox').hidden = which !== 'change';
    const th = this.cfg && this.cfg.task === 'threshold';
    $('stDirLegend').textContent = th ? 'Is the object left or right of straight ahead? Key 1 for left, 2 for right.' : 'Which way did the ball move? Key 1 for left, 2 for right.';
    $('stLeft').textContent = th ? '1: Left of straight ahead' : '1: It moved left';
    $('stRight').textContent = th ? '2: Right of straight ahead' : '2: It moved right';
    $('stBearing').value = '';
    for (const b of document.querySelectorAll('#stIdentBox button, #stDirBox button, #stChangeBox button')) b.disabled = false;
  },
  beginAnswer(at) {
    this.phase = 'answer'; this.trial.answerFrom = at;
    clearTimeout(this.timer);
    if (this.cfg.limit) this.timer = setTimeout(() => this.score({ timedOut: true }), this.cfg.limit * 1000 + Math.max(0, at - performance.now()));
  },
  onScan() {
    const tr = this.trial;
    if (!this.running || this.phase !== 'listen' || !tr || noSweep(tr.mode)) return;
    if (tr.task === 'change') {
      // The first event is the trial's own fresh sweep, so the change comes as sweep PRE + 1 begins.
      const n = ++tr.scans;
      if (n === CHANGE_PRE + 1) this.applyChange();
      else if (n > CHANGE_PRE + 1 + CHANGE_POST) this.askChange();
      return;
    }
    // The first event is the trial's own fresh sweep; the sound stops when sweep K has ended.
    if (++tr.scans > this.cfg.k) this.recall();
  },
  tick(now) {
    const tr = this.trial;
    // An active trial's turning, for a yoked replay later: every 50 ms at most.
    if (this.running && tr && tr.path && (this.phase === 'listen' || this.phase === 'answer')) {
      const ms = Math.round(now - tr.t0), last = tr.path[tr.path.length - 1];
      if (ms - last[0] >= Yokes.GAP_MS && tr.path.length < Yokes.MAX_SAMPLES) tr.path.push([ms, Math.round((Motion.uyaw - tr.base) * 100)]);
    }
    // The manual and all-at-once modes have no sweeps to count, so they listen for scan times instead.
    if (!this.running || this.phase !== 'listen' || !tr || !noSweep(tr.mode)) return;
    const T = Settings.num('scanT') * 1000;
    if (tr.task === 'change') {
      if (!tr.changed && now - tr.t0 >= CHANGE_PRE * T) this.applyChange();
      else if (tr.changed && now - tr.t0 >= (CHANGE_PRE + CHANGE_POST) * T) this.askChange();
      return;
    }
    if (now - tr.t0 >= this.cfg.k * T) this.recall();
  },
  applyChange() {
    const tr = this.trial; if (tr.changed) return;
    tr.changed = true;
    if (tr.kind === 'appear') this.probe = tr.probeAz;
    else if (tr.kind === 'vanish') this.probe = null;
    else if (tr.kind === 'move') this.probe = tr.probeAz2;
  },
  askChange() {
    const lim = this.cfg.limit ? ` You have ${this.cfg.limit} seconds.` : '';
    this.prompt = `Did anything change? 1 nothing changed, 2 something changed but not sure what, 3 appeared, 4 vanished, 5 moved.${lim}`;
    $('stPrompt').textContent = this.prompt;
    for (const b of document.querySelectorAll('#stChangeBox button')) b.disabled = false;
    this.beginAnswer(performance.now());
    $('stCh1').focus();
    Announce.say(this.prompt, 'study', true);
  },
  chooseChange(said) {
    if (!this.running || this.phase !== 'answer' || this.cfg.task !== 'change') return;
    const tr = this.trial, changed = said !== 'none', signal = tr.kind !== 'none';
    this.score({ answer: changed ? 'changed' : 'not changed', said, correct: changed === signal,
      sdt: signal ? (changed ? 'hit' : 'miss') : (changed ? 'fa' : 'cr') });
  },
  // Imagery: mute, hand turning back to the user, and name the object to face.
  recall() {
    const tr = this.trial, lim = this.cfg.limit ? ` You have ${this.cfg.limit} seconds.` : '';
    this.muted = true; setVol(); Drive.stop();
    // The sound stops at the ears one output delay after the mute.
    tr.listenEnd = performance.now() + Engine.outLatency();
    tr.turnFrom = Motion.uyaw; this.turnText = '';
    this.prompt = `Sound off. From memory, turn to face the ${tr.target.name}, then press Enter. Or type its bearing from straight ahead.${lim}`;
    $('stPrompt').textContent = this.prompt;
    this.beginAnswer(performance.now());
    if (document.activeElement !== $('stBearing')) $('answerTurn').focus();
    Announce.say(this.prompt, 'study', true);
  },
  repeat() {
    if (!this.running || !this.prompt) { Announce.say('No study trial is running.', 'study', true); return; }
    Announce.say(this.prompt, 'study', true);
  },
  canFace() { return this.running && this.phase === 'answer' && (this.cfg.task === 'locate' || this.cfg.task === 'imagery'); },
  confirmFace() {
    if (!this.canFace()) { if (this.running && this.phase === 'listen') Announce.say('Keep listening: the question comes when the sound stops.', 'study', true); return; }
    const raw = $('stBearing').value.trim().replace(/[−–]/g, '-').replace(/°|degrees?/gi, '').trim();
    let off = 0;
    if (raw) {
      off = Number(raw);
      if (!Number.isFinite(off) || Math.abs(off) > 360) {
        Announce.say('Type the bearing as a number of degrees, from minus 180 to 180, or leave the box empty.', 'study', true);
        $('stBearing').focus(); return;
      }
    }
    const tr = this.trial, ans = wrap360(Motion.yaw + off), signed = relAz(ans, tr.target.az);
    this.score({ answer: Math.round(ans), err: Math.abs(signed), signed });
  },
  numberKey(n) {
    if (!this.running || this.phase !== 'answer') return false;
    if (this.cfg.task === 'identify' && n <= Scene.objs.length) { this.choose(Scene.objs[n - 1].name); return true; }
    if ((this.cfg.task === 'motion' || this.cfg.task === 'threshold') && n <= 2) { this.chooseDir(n === 1 ? -1 : 1); return true; }
    if (this.cfg.task === 'change' && n <= 5) { this.chooseChange(['none', 'unsure', 'appear', 'vanish', 'move'][n - 1]); return true; }
    return false;
  },
  choose(name) { if (this.running && this.phase === 'answer' && this.cfg.task === 'identify') this.score({ answer: name, correct: name === this.trial.target.name }); },
  chooseDir(d) {
    if (!this.running || this.phase !== 'answer') return;
    if (this.cfg.task === 'motion') this.score({ answer: d < 0 ? 'left' : 'right', correct: d === this.trial.dir });
    else if (this.cfg.task === 'threshold') this.score({ answer: d < 0 ? 'left' : 'right', correct: d === this.trial.side });
  },
  // The raw rates of the sound on this trial: picture points per second and the pitch-separation limit.
  rawRates(p) {
    if (!p || !p.cols || !p.T) return {};
    if (p.mode === 'chord') return { tau: null, sweep: null, px: null, lim: null };
    if (p.split) {
      const f = splitFigures(p), streams = f.alt ? 1 : 2;
      return { tau: f.tau, sweep: f.sweep, px: streams * p.rows / f.tau, lim: Math.min(f.bounds[0], f.bounds[1]) };
    }
    const tau = p.T / p.cols;
    return { tau, sweep: p.mode === 'manual' ? null : tau * (p.w1 - p.w0 + 1), px: p.rows / tau, lim: 1 + (p.fh - p.fl) * tau / 2 };
  },
  score(res) {
    if (!this.running || this.phase !== 'answer') return;
    clearTimeout(this.timer);
    const c = this.cfg, tr = this.trial, now = performance.now(), p = Scanner.p || {};
    const rt = res.timedOut ? null : Math.max(0, Math.round(now - tr.answerFrom));
    this.phase = 'feedback';
    Drive.stop(); this.ball = null; this.ballOn = false; this.probe = null; this.muted = false; setVol();
    const truth = c.task === 'motion' ? (tr.dir < 0 ? 'left' : 'right') : c.task === 'threshold' ? (tr.side < 0 ? 'left' : 'right') : tr.target.name;
    const round1 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10;
    const round3 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000;
    const rr = this.rawRates(p), ctx = Engine.ctx, ck = Checks.saved();
    // Answered before the trial's sound reached the ears: nothing was heard, so no listening time.
    const early = this.awaitOnset === tr;
    if (early) this.awaitOnset = null;
    const onsetOk = tr.onset != null && Number.isFinite(tr.onset);
    const listenEnd = c.task === 'imagery' ? tr.listenEnd : now;
    // The staircase moves on scored trials only.
    if (c.task === 'threshold' && !tr.practice && !res.timedOut) Stair.update(this.stair, !!res.correct);
    StudyLog.add({ time: new Date().toISOString(), session: this.session, block: this.block, trial: tr.n, task: c.task, mode: tr.mode,
      mode_choice: c.mode, motion: c.motion, recording: c.motion === 'replay' ? (c.yoke ? Yokes.label(c.yoke) : c.rec.name) : '', auto_speed_deg_s: c.motion === 'const' ? c.speed : null,
      sweeps: c.task === 'imagery' ? c.k : null, time_limit_s: c.limit || null, target: truth,
      answer: res.timedOut ? '' : res.answer, error_deg: res.timedOut || res.err == null ? null : round1(res.err),
      signed_error_deg: res.timedOut || res.signed == null ? null : round1(res.signed),
      correct: res.timedOut ? (ERROR_TASKS[c.task] || c.task === 'change' ? null : false) : res.correct == null ? null : res.correct,
      rt_ms: rt, timed_out: !!res.timedOut, scan_time_s: p.T, resolution: `${p.cols}x${p.rows}`,
      field_width_pct: Settings.num('width'), source: Source.kind, engine: Engine.kind, split: tr.split, split_choice: c.split,
      fallback: !!tr.fallback, gentle: gentleOn(),
      change_kind: c.task === 'change' ? tr.kind : null, change_answer: c.task === 'change' && !res.timedOut ? res.said : null,
      sdt: c.task === 'change' && !res.timedOut ? res.sdt : null,
      motion_layer: tr.f.mlayer, motion_layer_choice: c.mlayer, fovea: tr.f.fovea ? Scanner.foveaName() : 'uniform', fovea_choice: c.fovea,
      edges: tr.f.edges, edges_choice: c.edges, split_pattern: tr.split && !this.fallback ? $('splitPat').value : '',
      practice: tr.practice, seed: c.seed, trial_index: tr.index, start_heading_deg: round1(wrap360(tr.face)),
      target_az_deg: ['locate', 'identify', 'imagery', 'threshold'].includes(c.task) ? tr.target.az : null, probe_az_deg: c.task === 'change' ? round1(tr.probeAz) : null,
      probe_moved_to_deg: c.task === 'change' && tr.kind === 'move' ? round1(tr.probeAz2) : null, probe_present: c.task === 'change' ? tr.present : null,
      ball_dir: c.task === 'motion' ? tr.dir : null, level_deg: c.task === 'threshold' ? round3(tr.level) : null,
      stair_reversals: c.task === 'threshold' ? this.stair.reversals.length : null,
      freq_lo_hz: p.fl, freq_hi_hz: p.fh, col_time_ms: rr.tau == null ? null : round3(rr.tau * 1000), sweep_s: round3(rr.sweep),
      raw_px_s: rr.px == null ? null : Math.round(rr.px), pitch_limit_rows: round1(rr.lim),
      onset_audio_s: onsetOk && tr.onsetAudio != null ? Math.round(tr.onsetAudio * 1e6) / 1e6 : null, onset_method: onsetOk ? tr.onsetMethod : early ? 'answered before the sound began' : 'not known',
      out_latency_ms: ctx ? round1(Engine.outLatency()) : null, base_latency_ms: ctx && ctx.baseLatency != null ? round1(ctx.baseLatency * 1000) : null,
      sample_rate: ctx ? ctx.sampleRate : null,
      rt_onset_ms: onsetOk && !res.timedOut ? Math.round(now - tr.onset) : null,
      listen_ms: onsetOk && listenEnd != null ? Math.max(0, Math.round(listenEnd - tr.onset)) : early ? 0 : null, trial_ms: Math.round(now - tr.t0),
      volume_pct: volUsed(), hp_check: ck.hp ? (ck.hp.passed ? 'passed' : 'failed') : '', hp_check_correct: ck.hp ? ck.hp.correct : null, hp_check_time: ck.hp ? ck.hp.time : '',
      stereo_check: ck.stereo ? (ck.stereo.passed ? 'passed' : 'failed') : '', stereo_check_time: ck.stereo ? ck.stereo.time : '',
      comfort_volume_pct: ck.level ? ck.level.vol : null, session_min: round1((now - this.sessionT0) / 60000),
      yoked_from: c.yoke ? c.yoke.id : '', plan_id: c.planStep ? c.planStep.id : '', plan_step: c.planStep ? c.planStep.step + 1 : null,
      motion_estimate: selfMotion(), crop_pct: cropLog() });
    if (tr.path) this.paths.push({ trial: tr.n, practice: tr.practice, samples: tr.path.slice() });
    let msg;
    if (res.timedOut) msg = `Time is up. ${c.feedback || tr.practice ? (c.task === 'motion' ? `The ball moved ${truth}.` : c.task === 'threshold' ? `It was to the ${truth}.` : c.task === 'identify' ? `It was the ${truth}.` : c.task === 'change' ? `${cap1(CHANGE_NAMES[tr.kind])}.` : '') : ''}`;
    else if (ERROR_TASKS[c.task]) {
      const e = Math.round(res.err), side = Math.round(res.signed) > 0 ? 'to the right of it' : 'to the left of it';
      msg = c.feedback || tr.practice ? (e === 0 ? `Spot on: you faced the ${truth}.` : `${e} degrees off: you pointed ${side}.`) : 'Answer recorded.';
    } else if (c.task === 'identify') msg = c.feedback || tr.practice ? (res.correct ? `Right: it was the ${truth}.` : `Not this time: it was the ${truth}, not the ${res.answer}.`) : 'Answer recorded.';
    else if (c.task === 'change') {
      const what = tr.kind === 'none' ? 'nothing changed' : CHANGE_NAMES[tr.kind];
      const kindNote = res.correct && tr.kind !== 'none' && ['appear', 'vanish', 'move'].includes(res.said) ? (res.said === tr.kind ? ' You named it, too.' : ` It was not ${CHANGE_NAMES[res.said]}, though.`) : '';
      msg = c.feedback || tr.practice ? (res.correct ? `Right: ${what}.${kindNote}` : `Not this time: ${what}.`) : 'Answer recorded.';
    } else if (c.task === 'threshold') {
      const deg = tr.level >= 1 ? tr.level.toFixed(1) : tr.level.toFixed(2);
      msg = c.feedback || tr.practice ? `${res.correct ? 'Right' : 'Not this time'}: the ${tr.target.name} was ${deg} degrees to the ${truth}.` : 'Answer recorded.';
    }
    else msg = c.feedback || tr.practice ? (res.correct ? `Right: it moved ${truth}.` : `Not this time: it moved ${truth}.`) : 'Answer recorded.';
    if (tr.practice) msg += ' Practice, not scored.';
    if (rt != null) msg += ` ${secondsWords(rt / 1000)}.`;
    if (this.blind && c.feedback) msg += ` The mode was ${MODE_NAMES[tr.mode]}.`;
    if (c.split === 'random' && c.feedback) msg += ` Split-ear streams were ${tr.split ? 'on' : 'off'}.`;
    for (const F of FACTORS) if (c[F.key] === 'random' && c.feedback) msg += ` ${cap1(F.name)} was ${tr.f[F.key] ? 'on' : 'off'}.`;
    for (const b of document.querySelectorAll('#stIdentBox button, #stDirBox button, #stChangeBox button')) b.disabled = true;
    const last = this.i >= this.total();
    msg += last ? ' That was the last trial. Press N or Finish block for the block summary.' : tr.practice && this.i === c.practice ? ' Practice is over; the scored trials start next. Press N or Next trial when you are ready.' : ' Press N or Next trial when you are ready.';
    $('stResult').textContent = msg; $('stResult').hidden = false;
    $('stNext').textContent = last ? 'Finish block' : 'Next trial'; $('stNext').hidden = false; $('stNext').focus();
    this.prompt = msg;
    Announce.say(msg, 'study', true);
    Progress.render();
  },
  stop() { if (this.running) this.finish(true); },
  finish(stopped) {
    clearTimeout(this.timer); Drive.stop();
    const c = this.cfg, all = StudyLog.load().filter(r => r.session === this.session && r.block === this.block), rows = all.filter(r => !r.practice);
    const usedFallback = this.fallback;
    // An active block's paths are kept for a yoked replay later.
    if (c.motion === 'active' && this.paths.length && rows.length)
      Yokes.add({ id: 'y' + Date.now().toString(36), created: new Date().toISOString(), session: this.session, block: this.block, task: c.task,
        seed: c.seed, n: c.n, practice: c.practice, k: c.k, mode_choice: c.mode, trials: this.paths });
    if (c.planStep && rows.length) Plan.done(c.planStep);
    Object.assign(this, { f: {}, running: false, mode: null, split: null, blind: false, muted: false, ball: null, ballOn: null, probe: null, fallback: false, phase: 'idle', trial: null, prompt: '', awaitOnset: null, paths: [] });
    setVol(); Motion.autoOff = false; lockModeRadios();
    $('viewsHidden').hidden = true; $('viewsH').closest('section').classList.remove('views-hidden');
    $('stStart').disabled = false; $('stStop').disabled = true; $('trialBox').hidden = true;
    for (const id of STUDY_FIELDS) $(id).disabled = false;
    Scanner.push();
    let msg = `${stopped ? 'Block stopped' : 'Block finished'}. ${rows.length ? Progress.blockWords(c.task, rows) : all.length ? 'Only practice trials were answered.' : 'No trials were answered.'}`;
    if (all.length > rows.length) msg += ` ${all.length - rows.length} practice trial${all.length - rows.length === 1 ? ' was' : 's were'} left out of the score.`;
    if (usedFallback) msg += ' The single-stream fallback was used in this block; that is recorded, not counted against you.';
    // An offer only: a journal note is never required, and nothing opens by itself.
    if ($('stJournal').checked && rows.length) {
      this.offer = { session: this.session, block: this.block };
      $('stJournalBtn').hidden = false;
      msg += ' If you like, add a journal note about how it felt: press J, or Add a journal note.';
    }
    note('stMsg', msg, 'study');
    $('stStart').focus();
    Recs.render(); Progress.render();
  },
  // Relative turn since the trial (or, for imagery, the recall) began: never the heading itself.
  updateTurnText(now) {
    const tr = this.trial; if (!this.running || !tr) return;
    const el = $('answerTurn');
    let text, val = 0;
    if (this.phase === 'listen' && this.cfg.motion !== 'active') text = 'turning is off until the sound stops';
    else {
      val = Math.round(((Motion.uyaw - tr.turnFrom) % 360 + 540) % 360 - 180);
      val = Math.round(val / 5) * 5;
      text = val === 0 ? 'straight ahead, as the trial began' : `${Math.abs(val)} degrees ${val > 0 ? 'right' : 'left'} of where you began`;
    }
    if (text === this.turnText) return;
    if (document.activeElement === el && now - userTurnAt > 1500 && now - this.turnTextAt < 5000) return;
    this.turnText = text; this.turnTextAt = now;
    el.setAttribute('aria-valuenow', String(val)); el.setAttribute('aria-valuetext', text); $('answerTurnText').textContent = text;
  },
  describeParts() {
    if (!this.running) return [];
    const listen = this.cfg.task === 'change' ? 'listening; any change comes between sweeps, and then the question' : 'listening; the question comes when the sound stops';
    const phase = { listen, answer: 'waiting for your answer', feedback: 'answered; press N for the next trial', ready: 'starting', break: 'on a break; press N to go on' }[this.phase];
    const tr = this.trial, which = tr && tr.practice ? `Practice trial ${tr.n}` : `Trial ${tr ? tr.n : Math.max(0, this.i - this.cfg.practice)}`;
    const p = [`Study block ${this.block} of session ${this.session}: ${this.cfgWords()}. ${which}, ${phase}.`];
    if (this.fallback) p.push('The single-stream fallback is on for the rest of this block: split-ear streams are off.');
    if (this.phase === 'answer' && this.prompt) p.push(this.prompt);
    return p;
  }
};
