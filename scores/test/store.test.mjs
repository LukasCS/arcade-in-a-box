import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { check, GAMES, KEEP, Store } from '../store.mjs';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'scores-')), 'scores.json');

test('a clean entry passes, with the name trimmed', () => {
  assert.deepEqual(check({ game: 'dodge', name: '  Ana ', points: 120, extra: 1 }), { game: 'dodge', name: 'Ana', points: 120 });
  assert.deepEqual(check({ game: 'aim', name: 'Ñandú 2', points: 0 }), { game: 'aim', name: 'Ñandú 2', points: 0 });
});

test('bad entries are refused with a message for the player', () => {
  const bad = [
    [null, /send an object/],
    [[], /send an object/],
    [{ game: 'chess', name: 'Ana', points: 1 }, /game must be one of/],
    [{ game: 'dodge', name: '', points: 1 }, /the name needs/],
    [{ game: 'dodge', name: 'thirteen chars', points: 1 }, /the name needs/],
    [{ game: 'dodge', name: '<b>x</b>', points: 1 }, /the name needs/],
    [{ game: 'dodge', name: 7, points: 1 }, /the name needs/],
    [{ game: 'dodge', name: 'Ana', points: 1.5 }, /whole number/],
    [{ game: 'dodge', name: 'Ana', points: -1 }, /whole number/],
    [{ game: 'dodge', name: 'Ana', points: '12' }, /whole number/],
    [{ game: 'reflex', name: 'Ana', points: 1001 }, /from 0 to 1000/],
  ];
  for (const [entry, message] of bad) assert.throws(() => check(entry), message);
});

test('only the best five of a game are kept, best first; a tie keeps the earlier one ahead', () => {
  const store = new Store(fresh());
  const places = [50, 70, 60, 70, 10, 90].map((points, n) => store.add({ game: 'tiles', name: `P${n}`, points }, new Date(2026, 0, 1, 0, n)));
  assert.deepEqual(places, [1, 1, 2, 2, 5, 1]);
  assert.deepEqual(store.scores.tiles.map((row) => `${row.name}:${row.points}`), ['P5:90', 'P1:70', 'P3:70', 'P2:60', 'P0:50']);
  assert.equal(store.add({ game: 'tiles', name: 'Low', points: 5 }), 0, 'a score below the list gets place 0');
  assert.equal(store.scores.tiles.length, KEEP);
  assert.deepEqual(store.scores.echo, [], 'other games are untouched');
});

test('scores are on disk after every change and are read back by a new store', () => {
  const file = fresh();
  const first = new Store(file);
  first.add({ game: 'echo', name: 'Ana', points: 300 });
  first.add({ game: 'aim', name: 'Beto', points: 1500 });
  const second = new Store(file);
  assert.deepEqual(second.scores.echo.map((row) => row.name), ['Ana']);
  assert.deepEqual(second.scores.aim.map((row) => row.points), [1500]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), GAMES);
  assert.deepEqual(readdirSync(join(file, '..')), ['scores.json'], 'no temporary file is left behind');
});

test('a file with unknown games or too many rows is cut to what the service keeps', () => {
  const file = fresh();
  writeFileSync(file, JSON.stringify({ chess: [{ name: 'X', points: 1 }], dodge: Array.from({ length: 9 }, (_, n) => ({ name: 'A', points: 9 - n, at: '2026-01-01T00:00:00.000Z' })) }));
  const store = new Store(file);
  assert.equal(store.scores.dodge.length, KEEP);
  assert.equal(store.scores.chess, undefined);
});
