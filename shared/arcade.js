// Shared by every game: the box at the end of a game, and where a score goes.
// Behind the lobby there is a score service at ../../api/scores. A static copy of the arcade
// (GitHub Pages) has none, so the score is kept in this browser instead.
const Arcade = (() => {
  const API = '../../api/scores';
  const KEY = 'arcade-scores';
  const KEEP = 5;

  function local() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  }

  async function save(game, name, points) {
    let answer = null;
    try {
      answer = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ game, name, points }) });
    } catch { /* no service to reach */ }
    if (answer && answer.ok) return 'server';
    if (answer && answer.status === 400) throw new Error((await answer.json()).error);
    const all = local();
    const list = all[game] || [];
    list.push({ name, points, at: new Date().toISOString() });
    list.sort((a, b) => b.points - a.points);
    all[game] = list.slice(0, KEEP);
    localStorage.setItem(KEY, JSON.stringify(all));
    return 'browser';
  }

  function state(value) {
    document.body.dataset.state = value;
  }

  /** Shows the points and a way to save them. `again` starts a new game. */
  function finish(game, points, again) {
    state('over');
    document.body.dataset.points = String(points);
    delete document.body.dataset.saved;
    document.querySelector('.over')?.remove();
    const box = document.createElement('section');
    box.className = 'over';
    box.setAttribute('aria-label', 'Game over');
    box.innerHTML = '<h2>Game over</h2><div class="points"></div><form><label for="name">Your name, up to 12 letters</label>'
      + '<input id="name" maxlength="12" required pattern="[\\p{L}\\p{N} _\\-]{1,12}" autocomplete="nickname">'
      + '<div class="row"><button type="submit" id="save">Save score</button><button type="button" class="quiet" id="again">Play again</button></div></form><p class="saved" role="status"></p>';
    box.querySelector('.points').textContent = `${points} points`;
    const input = box.querySelector('input');
    input.value = localStorage.getItem('arcade-name') || '';
    const said = box.querySelector('.saved');
    box.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      localStorage.setItem('arcade-name', name);
      box.querySelector('#save').disabled = true;
      try {
        const where = await save(game, name, points);
        said.classList.remove('bad');
        said.textContent = where === 'server' ? 'Saved in the score container.' : 'Saved in this browser: this copy of the arcade has no score container.';
        document.body.dataset.saved = where;
        window.parent?.postMessage({ arcade: 'saved', game }, location.origin);
      } catch (error) {
        said.classList.add('bad');
        said.textContent = `Not saved: ${error.message}`;
        box.querySelector('#save').disabled = false;
      }
    });
    box.querySelector('#again').addEventListener('click', () => {
      box.remove();
      again();
    });
    document.querySelector('main').append(box);
    box.scrollIntoView({ block: 'nearest' });
  }

  return { finish, state, local };
})();
