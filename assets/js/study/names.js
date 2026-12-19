/* The study's names in words and its fixed lists: tasks, change kinds, motion conditions,
   the tasks scored as an angle error, the block's other factors and the change timing. */

export const TASK_NAMES = { locate: 'locate', identify: 'identify', imagery: 'imagery', motion: 'motion direction', change: 'change detection', threshold: 'threshold' };
export const CHANGE_NAMES = { none: 'nothing changed', appear: 'something appeared', vanish: 'something vanished', move: 'something moved', unsure: 'something changed' };
// Change detection: sweeps heard before the change point, and after it before the question.
export const CHANGE_PRE = 2, CHANGE_POST = 2;
export const MOTION_NAMES = { still: 'still', active: 'active self-turn', replay: 'passive replay', const: 'constant auto-turn' };
export const ERROR_TASKS = { locate: true, imagery: true };
// The block's other factors: each off, on or drawn at random per trial.
export const FACTORS = [{ key: 'mlayer', name: 'motion layer' }, { key: 'fovea', name: 'foveated centre' }, { key: 'edges', name: 'edge emphasis' }];
