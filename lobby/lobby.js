// The lobby page. It runs in two places:
//  - behind the lobby container, where /api/scores, /play/<game>/health and /sizes.json are answered by containers;
//  - as a static copy (GitHub Pages), where the games are plain files, scores stay in the browser,
//    and sizes.json holds what the build measured.
const GAMES = [
  { id: 'dodge', name: 'Dodge', about: 'Step aside from falling blocks.', inside: 'An own web server in C, linked statically. FROM scratch.' },
  { id: 'echo', name: 'Echo', about: 'Repeat a growing sequence of pads.', inside: 'A Rust web server with the game compiled in. FROM scratch.' },
  { id: 'reflex', name: 'Reflex', about: 'Press the moment it turns green.', inside: 'Go\'s standard web server, game embedded. FROM scratch.' },
  { id: 'tiles', name: 'Tiles', about: 'Slide eight tiles into order.', inside: 'nginx on Alpine, not as root.' },
  { id: 'aim', name: 'Aim', about: 'Hit ten targets fast.', inside: 'Python\'s built-in file server on Debian slim.' },
];
const OTHERS = {
  lobby: 'This page and the way in: nginx on Alpine.',
  scores: 'The score service: Node on Alpine, with a volume.',
  weigh: 'Measures this table once and exits: Go, FROM scratch.',
};
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
let live = false;

function size(bytes) {
  if (bytes < 1e6) return `${(bytes / 1e3).toFixed(bytes < 1e5 ? 1 : 0)} kB`;
  return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 2 : 1)} MB`;
}

async function json(url) {
  const answer = await fetch(url, { cache: 'no-store' });
  if (!answer.ok) throw new Error(String(answer.status));
  return answer.json();
}

function open(game) {
  $('player').hidden = false;
  $('player-title').textContent = `Playing ${game.name}`;
  $('frame').title = `The game ${game.name}`;
  $('frame').src = `play/${game.id}/`;
  document.body.dataset.playing = game.id;
  $('player').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  $('close').focus({ preventScroll: true });
}

function drawGames() {
  $('games').replaceChildren(...GAMES.map((game) => {
    const health = el('span', { className: 'health', id: `health-${game.id}` });
    const play = el('button', { type: 'button', textContent: `Play ${game.name}` });
    play.dataset.play = game.id;
    play.addEventListener('click', () => open(game));
    return el('li', { className: 'game' },
      el('h3', {}, game.name), el('p', {}, game.about), el('p', { className: 'inside' }, game.inside), health,
      el('div', { className: 'row' }, play, el('a', { href: `play/${game.id}/`, textContent: 'Open alone' })));
  }));
}

async function drawHealth() {
  await Promise.all(GAMES.map(async (game) => {
    const mark = $(`health-${game.id}`);
    if (!live) { mark.textContent = ''; return; }
    try {
      const answer = await fetch(`play/${game.id}/health`, { cache: 'no-store' });
      mark.textContent = answer.ok ? 'Container healthy' : `Container answers ${answer.status}`;
      mark.dataset.ok = String(answer.ok);
    } catch {
      mark.textContent = 'Container does not answer';
      mark.dataset.ok = 'false';
    }
  }));
}

async function drawSizes() {
  const body = $('sizes').tBodies[0];
  let rows;
  try {
    rows = await json('sizes.json');
  } catch {
    $('sizes-note').textContent = 'No sizes were measured for this copy.';
    return;
  }
  rows.sort((a, b) => a.bytes - b.bytes);
  const least = rows[0].bytes;
  body.replaceChildren(...rows.map((row, n) => {
    const id = row.image.replace('arcade/', '');
    const game = GAMES.find((g) => g.id === id);
    return el('tr', {},
      el('td', {}, String(n + 1)), el('th', { scope: 'row' }, row.image), el('td', {}, game ? game.inside : OTHERS[id] ?? ''),
      el('td', { className: 'num' }, size(row.bytes)), el('td', { className: 'num' }, n === 0 ? '1' : Math.round(row.bytes / least).toLocaleString('en')));
  }));
  document.body.dataset.sizes = String(rows.length);
  $('sizes-note').textContent = live
    ? 'Measured a moment ago by the weigh container: the sizes of the images on this computer, as its Docker engine reports them.'
    : 'Measured when this copy was built, on the build machine, as its Docker engine reported them.';
}

async function drawScores() {
  let scores;
  if (live) {
    try { scores = await json('api/scores'); } catch { scores = {}; }
  } else {
    try { scores = JSON.parse(localStorage.getItem('arcade-scores')) || {}; } catch { scores = {}; }
  }
  $('scores-note').textContent = live
    ? 'Kept by the score container on a volume: they are still here after docker compose down and up.'
    : 'This copy has no score container, so scores stay in this browser.';
  $('scores').replaceChildren(...GAMES.map((game) => {
    const list = scores[game.id] ?? [];
    const rows = list.length
      ? el('ol', {}, ...list.map((row) => el('li', {}, el('span', {}, row.name), el('span', { className: 'num' }, String(row.points)))))
      : el('p', { className: 'none' }, 'No score yet');
    const box = el('div', { className: 'score' }, el('h3', {}, game.name), rows);
    box.dataset.game = game.id;
    return box;
  }));
  document.body.dataset.scores = String(Object.values(scores).reduce((n, list) => n + list.length, 0));
}

async function main() {
  drawGames();
  try {
    const scores = await json('api/scores');
    live = typeof scores === 'object' && scores !== null && 'dodge' in scores;
  } catch {
    live = false;
  }
  document.body.dataset.mode = live ? 'containers' : 'static';
  $('mode').textContent = live
    ? 'You are talking to the containers: this page comes from the lobby container, each game from its own.'
    : 'This is a static copy of the arcade. The games play the same; the containers run when you start it yourself (see below).';
  await Promise.all([drawHealth(), drawSizes(), drawScores()]);
  document.body.dataset.ready = 'true';
}

$('close').addEventListener('click', () => {
  $('player').hidden = true;
  $('frame').src = 'about:blank';
  delete document.body.dataset.playing;
  drawScores();
});
window.addEventListener('message', (event) => {
  if (event.origin === location.origin && event.data?.arcade === 'saved') drawScores();
});
main();
