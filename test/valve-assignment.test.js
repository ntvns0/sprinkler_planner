import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignSprinklerToValve,
  deriveValveFromPipes,
  getHeadsForValve,
  getNearestValve,
  getValveForSprinkler,
  getZoneStats,
  migrateSprinklerValveAssignments,
  state
} from '../src/plan-state.js';

function resetState({ sprinklers = [], valves = [], pipes = [] } = {}) {
  state.sprinklers = sprinklers;
  state.valves = valves;
  state.pipes = pipes;
}

function makeValve(id, x, z, maxFlow = 13) {
  return { id, x, z, name: `Valve ${id}`, maxFlow, runTime: 15, pipeSize: '1' };
}

function makeHead(id, x, z, valveId, flow = 1.6) {
  return { id, x, z, flow, radius: 12, arc: 180, headType: 'spray', name: `Head ${id}`, valveId };
}

test('reads zone membership from the head, not the pipe network', () => {
  resetState({
    valves: [makeValve('v1', -20, 0), makeValve('v2', 20, 0)],
    // The head is piped to v1 but explicitly assigned to v2; the assignment wins.
    sprinklers: [makeHead('h1', -18, 0, 'v2')],
    pipes: [{ id: 'p1', from: 'v1', to: 'h1' }]
  });
  assert.equal(getValveForSprinkler('h1').id, 'v2');
  assert.deepEqual(getHeadsForValve('v2').map((h) => h.id), ['h1']);
  assert.deepEqual(getHeadsForValve('v1'), []);
});

test('reports an unassigned head as having no valve', () => {
  resetState({
    valves: [makeValve('v1', 0, 0)],
    sprinklers: [makeHead('h1', 5, 0, null)]
  });
  assert.equal(getValveForSprinkler('h1'), null);
  assert.equal(getValveForSprinkler('missing'), null);
});

test('ignores an assignment pointing at a valve that no longer exists', () => {
  resetState({
    valves: [makeValve('v1', 0, 0)],
    sprinklers: [makeHead('h1', 5, 0, 'deleted-valve')]
  });
  assert.equal(getValveForSprinkler('h1'), null);
});

test('assigns and clears a head assignment', () => {
  resetState({
    valves: [makeValve('v1', 0, 0)],
    sprinklers: [makeHead('h1', 5, 0, null)]
  });
  assert.equal(assignSprinklerToValve('h1', 'v1'), true);
  assert.equal(getValveForSprinkler('h1').id, 'v1');

  // An unknown valve id clears the assignment rather than storing a dangling one.
  assignSprinklerToValve('h1', 'nope');
  assert.equal(state.sprinklers[0].valveId, null);
  assert.equal(assignSprinklerToValve('missing-head', 'v1'), false);
});

test('totals zone flow from explicitly assigned heads', () => {
  resetState({
    valves: [makeValve('v1', 0, 0, 5)],
    sprinklers: [
      makeHead('h1', 1, 0, 'v1', 2.0),
      makeHead('h2', 2, 0, 'v1', 2.0),
      makeHead('h3', 3, 0, null, 2.0)
    ]
  });
  const stats = getZoneStats('v1');
  assert.equal(stats.heads.length, 2);
  assert.ok(Math.abs(stats.flow - 4.0) < 1e-9);
  assert.equal(stats.overloaded, false);
  // Unassigned heads stay out of the total.
  assert.equal(stats.cycleVolume, 4.0 * 15);
});

test('flags a zone whose assigned heads exceed the valve budget', () => {
  resetState({
    valves: [makeValve('v1', 0, 0, 5)],
    sprinklers: [makeHead('h1', 1, 0, 'v1', 3.0), makeHead('h2', 2, 0, 'v1', 3.0)]
  });
  assert.equal(getZoneStats('v1').overloaded, true);
  assert.equal(getZoneStats('missing'), null);
});

test('migrates legacy plans by walking the pipe network once', () => {
  resetState({
    valves: [makeValve('v1', -20, 0)],
    // No valveId at all, as saved by older versions.
    sprinklers: [
      { id: 'h1', x: -18, z: 0, flow: 1.6, name: 'Head 1' },
      { id: 'h2', x: -14, z: 0, flow: 1.6, name: 'Head 2' }
    ],
    pipes: [
      { id: 'p1', from: 'v1', to: 'h1' },
      { id: 'p2', from: 'h1', to: 'h2' }
    ]
  });
  migrateSprinklerValveAssignments();
  // The run reaches h2 through h1, so both land on the valve feeding the run.
  assert.equal(state.sprinklers[0].valveId, 'v1');
  assert.equal(state.sprinklers[1].valveId, 'v1');
});

test('falls back to the nearest valve when no pipe run reaches a head', () => {
  resetState({
    valves: [makeValve('v1', -20, 0), makeValve('v2', 20, 0)],
    sprinklers: [{ id: 'h1', x: 18, z: 0, flow: 1.6, name: 'Head 1' }]
  });
  migrateSprinklerValveAssignments();
  assert.equal(state.sprinklers[0].valveId, 'v2');
});

test('migration repairs assignments to deleted valves and leaves valid ones alone', () => {
  resetState({
    valves: [makeValve('v1', 0, 0)],
    sprinklers: [makeHead('h1', 1, 0, 'gone'), makeHead('h2', 2, 0, 'v1')]
  });
  migrateSprinklerValveAssignments();
  assert.equal(state.sprinklers[0].valveId, 'v1', 'dangling assignment is repaired');
  assert.equal(state.sprinklers[1].valveId, 'v1', 'valid assignment is preserved');
});

test('leaves heads unassigned when there are no valves at all', () => {
  resetState({ valves: [], sprinklers: [{ id: 'h1', x: 0, z: 0, flow: 1.6 }] });
  migrateSprinklerValveAssignments();
  assert.equal(state.sprinklers[0].valveId, null);
  assert.equal(getNearestValve({ x: 0, z: 0 }), null);
});

test('derives the feeding valve across a multi-hop pipe run', () => {
  resetState({
    valves: [makeValve('v1', -20, 0)],
    sprinklers: [makeHead('h1', -18, 0), makeHead('h2', -14, 0), makeHead('h3', -10, 0)],
    pipes: [
      { id: 'p1', from: 'v1', to: 'h1' },
      { id: 'p2', from: 'h1', to: 'h2' },
      { id: 'p3', from: 'h2', to: 'h3' }
    ]
  });
  assert.equal(deriveValveFromPipes('h3').id, 'v1');
  // A head on no pipe run has nothing to derive from.
  resetState({ valves: [makeValve('v1', 0, 0)], sprinklers: [makeHead('h9', 5, 5)], pipes: [] });
  assert.equal(deriveValveFromPipes('h9'), null);
});
