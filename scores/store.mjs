// The high scores: the best five of every game, kept in one JSON file on a volume.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export const GAMES = ['dodge', 'echo', 'reflex', 'tiles', 'aim'];
export const KEEP = 5;
const MOST = { dodge: 100000, echo: 100000, reflex: 1000, tiles: 1000, aim: 2000 };

/** Returns a clean entry, or throws an Error whose message can be shown to the player. */
export function check(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('send an object with game, name and points');
  const { game, name, points } = entry;
  if (!GAMES.includes(game)) throw new Error(`game must be one of ${GAMES.join(', ')}`);
  if (typeof name !== 'string' || !/^[\p{L}\p{N} _-]{1,12}$/u.test(name.trim())) throw new Error('the name needs 1 to 12 letters, digits, spaces, _ or -');
  if (!Number.isInteger(points) || points < 0 || points > MOST[game]) throw new Error(`points must be a whole number from 0 to ${MOST[game]}`);
  return { game, name: name.trim(), points };
}

export class Store {
  constructor(file) {
    this.file = file;
    this.scores = Object.fromEntries(GAMES.map((game) => [game, []]));
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      for (const game of GAMES) if (Array.isArray(saved[game])) this.scores[game] = saved[game].slice(0, KEEP);
    }
  }

  /** Adds a checked entry. Returns its place (1 is best), or 0 when it did not make the list. */
  add(entry, now = new Date()) {
    const { game, name, points } = check(entry);
    const row = { name, points, at: now.toISOString() };
    const list = this.scores[game];
    list.push(row);
    list.sort((a, b) => b.points - a.points || a.at.localeCompare(b.at)); // on a tie the earlier score stays ahead
    this.scores[game] = list.slice(0, KEEP);
    const place = this.scores[game].indexOf(row) + 1;
    if (place) this.save();
    return place;
  }

  /** Writes a new file and renames it over the old one, so a crash never leaves half a file. */
  save() {
    const temp = `${this.file}.new`;
    writeFileSync(temp, JSON.stringify(this.scores));
    renameSync(temp, this.file);
  }
}
