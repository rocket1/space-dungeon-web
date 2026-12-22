import { Game } from './game.js';
import { loadSprites } from './sprites.js';
import { DEFAULT_LEVEL, findLevel, getAllLevels } from './levels.js';
import { fitCanvas } from './render.js';

const $ = (selector) => document.querySelector(selector);

const canvas = $('#game');
const stage = $('#stage');
const levelSelect = $('#level-select');
const overlay = $('#overlay');
const overlayTitle = $('#overlay-title');
const overlayMessage = $('#overlay-message');
const overlayButton = $('#overlay-button');

const OVERLAY_TEXT = {
  paused: { title: 'Paused', button: 'Resume' },
  won: { title: 'You win!', button: 'Play again' },
  dead: { title: "Sorry, you're dead.", button: 'Play again' },
};

const game = new Game(canvas, await loadSprites());
let levelId = new URLSearchParams(location.search).get('level') ?? DEFAULT_LEVEL.id;

function populateLevelSelect() {
  levelSelect.replaceChildren(
    ...getAllLevels().map((level) => new Option(level.name, level.id, false, level.id === levelId)),
  );
}

function startLevel(id) {
  const level = findLevel(id) ?? DEFAULT_LEVEL;
  levelId = level.id;
  const url = new URL(location.href);
  url.searchParams.set('level', levelId);
  history.replaceState(null, '', url);
  $('#edit-link').href = `editor.html?level=${encodeURIComponent(levelId)}`;
  populateLevelSelect();
  game.load(level);
  fit();
}

function fit() {
  fitCanvas(canvas, stage.clientWidth, stage.clientHeight);
}

game.addEventListener('hud', ({ detail }) => {
  $('#gold').textContent = `${detail.gold} / ${detail.goldTotal}`;
  $('#kills').textContent = detail.kills;
  const fill = $('#oxygen-fill');
  fill.style.width = `${(detail.oxygen / detail.oxygenMax) * 100}%`;
  fill.classList.toggle('critical', detail.critical);
});

game.addEventListener('status', ({ detail: { status, message } }) => {
  const text = OVERLAY_TEXT[status];
  overlay.hidden = !text;
  if (!text) return;
  overlay.dataset.status = status;
  overlayTitle.textContent = text.title;
  overlayMessage.textContent = message;
  overlayButton.textContent = text.button;
});

overlayButton.addEventListener('click', () => {
  if (game.status === 'paused') game.togglePause();
  else startLevel(levelId);
  overlayButton.blur();
});

levelSelect.addEventListener('change', () => {
  startLevel(levelSelect.value);
  levelSelect.blur();
});

window.addEventListener('keydown', (e) => {
  const ended = game.status === 'won' || game.status === 'dead';
  if (e.code === 'KeyR' || (ended && e.code === 'Enter')) startLevel(levelId);
});

// Pick up levels saved from the editor in another tab.
window.addEventListener('storage', populateLevelSelect);
window.addEventListener('resize', fit);

startLevel(levelId);
game.start();
