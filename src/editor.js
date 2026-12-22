import { Tile, isSolid } from './tiles.js';
import { loadSprites } from './sprites.js';
import { TILE_SIZE, drawLevel, drawSprite, drawTile, fitCanvas } from './render.js';
import {
  createBlankLevel,
  deleteCustomLevel,
  findLevel,
  getAllLevels,
  newLevelId,
  normalizeLevel,
  parseLevel,
  saveCustomLevel,
  serializeLevel,
} from './levels.js';

const MIN_SIZE = 5;
const MAX_WIDTH = 60;
const MAX_HEIGHT = 40;

const TOOLS = [
  { id: 'wall', label: 'Wall', tile: Tile.WALL },
  { id: 'floor', label: 'Floor / erase', tile: Tile.FLOOR },
  { id: 'gold', label: 'Space gold', tile: Tile.GOLD },
  { id: 'oxygen', label: 'Oxygen', tile: Tile.OXYGEN },
  { id: 'player', label: 'Player start', sprite: 'player' },
  { id: 'robot', label: 'Robot', sprite: 'robot' },
  { id: 'blue-key', label: 'Blue key', tile: Tile.BLUE_KEY },
  { id: 'blue-door', label: 'Blue door', tile: Tile.BLUE_DOOR },
  { id: 'green-key', label: 'Green key', tile: Tile.GREEN_KEY },
  { id: 'green-door', label: 'Green door', tile: Tile.GREEN_DOOR },
  { id: 'purple-key', label: 'Purple key', tile: Tile.PURPLE_KEY },
  { id: 'purple-door', label: 'Purple door', tile: Tile.PURPLE_DOOR },
];
const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
const ERASER = TOOLS[1];

const $ = (selector) => document.querySelector(selector);
const canvas = $('#editor-canvas');
const ctx = canvas.getContext('2d');
const stage = $('#stage');
const nameInput = $('#level-name');
const widthInput = $('#level-width');
const heightInput = $('#level-height');
const savedSelect = $('#saved-levels');
const statusEl = $('#status');

const sprites = await loadSprites();

let doc; // { id, name, tiles, player, robots }
let tool = TOOLS[0];
let dirty = false;
let hover = null;
let paintTool = null; // tool in use while the pointer is held down
let flash = null; // transient status message

// --- document --------------------------------------------------------------

function openLevel(level, { asCopy = false } = {}) {
  const { tiles, player, robots } = parseLevel(level);
  doc = {
    id: asCopy ? newLevelId() : level.id,
    name: asCopy ? `${level.name} (copy)` : level.name,
    tiles,
    player,
    robots,
  };
  setDirty(asCopy);
  syncInputs();
  resizeCanvas();
}

const width = () => doc.tiles[0].length;
const height = () => doc.tiles.length;
const isPlayerAt = (x, y) => doc.player?.x === x && doc.player?.y === y;
const robotIndexAt = (x, y) => doc.robots.findIndex((r) => r.x === x && r.y === y);

function toLevel() {
  return { id: doc.id, name: doc.name.trim() || 'Untitled level', rows: serializeLevel(doc) };
}

function setDirty(value) {
  dirty = value;
  document.title = `${dirty ? '• ' : ''}Space Dungeon Level Editor`;
  updateStatus();
}

function paint(x, y, current) {
  const before = serializeLevel(doc).join('\n');
  const robotIndex = robotIndexAt(x, y);

  if (current.id === 'player') {
    doc.player = { x, y };
    if (robotIndex !== -1) doc.robots.splice(robotIndex, 1);
    if (isSolid(doc.tiles[y][x])) doc.tiles[y][x] = Tile.FLOOR;
  } else if (current.id === 'robot') {
    if (isPlayerAt(x, y) || robotIndex !== -1) return;
    doc.robots.push({ x, y });
    if (isSolid(doc.tiles[y][x])) doc.tiles[y][x] = Tile.FLOOR;
  } else {
    // The player start can't be painted over, only moved.
    if (isPlayerAt(x, y) && current.tile !== Tile.FLOOR) return;
    if (robotIndex !== -1) doc.robots.splice(robotIndex, 1);
    doc.tiles[y][x] = current.tile;
  }

  if (serializeLevel(doc).join('\n') !== before) {
    setDirty(true);
    render();
  }
}

function resizeLevel(newWidth, newHeight) {
  doc.tiles = Array.from({ length: newHeight }, (_, y) =>
    Array.from({ length: newWidth }, (_, x) => doc.tiles[y]?.[x] ?? Tile.FLOOR),
  );
  doc.robots = doc.robots.filter((r) => r.x < newWidth && r.y < newHeight);
  if (doc.player && (doc.player.x >= newWidth || doc.player.y >= newHeight)) {
    doc.player = { x: Math.min(doc.player.x, newWidth - 1), y: Math.min(doc.player.y, newHeight - 1) };
    doc.tiles[doc.player.y][doc.player.x] = Tile.FLOOR;
  }
  setDirty(true);
  resizeCanvas();
}

function addBorder() {
  const w = width();
  const h = height();
  doc.tiles.forEach((row, y) =>
    row.forEach((_, x) => {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      if (edge && !isPlayerAt(x, y) && robotIndexAt(x, y) === -1) row[x] = Tile.WALL;
    }),
  );
  setDirty(true);
  render();
}

// --- persistence -----------------------------------------------------------

function save() {
  doc.name = nameInput.value.trim() || 'Untitled level';
  try {
    saveCustomLevel(toLevel());
  } catch (err) {
    showFlash(`Couldn't save: ${err.message}`, 'error');
    return false;
  }
  setDirty(false);
  populateSaved();
  showFlash(`Saved “${doc.name}”.`);
  return true;
}

function populateSaved() {
  savedSelect.replaceChildren(
    ...getAllLevels().map((level) =>
      new Option(level.builtin ? `${level.name} (built-in)` : level.name, level.id, false, level.id === doc?.id),
    ),
  );
}

function confirmDiscard() {
  return !dirty || confirm('You have unsaved changes. Discard them?');
}

function exportLevel() {
  const level = toLevel();
  const blob = new Blob([JSON.stringify(level, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${level.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'level'}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function importLevel(file) {
  try {
    const level = normalizeLevel(JSON.parse(await file.text()));
    if (!level) throw new Error('missing a "rows" array');
    if (level.rows.length > MAX_HEIGHT || level.rows[0].length > MAX_WIDTH) {
      throw new Error(`level is larger than ${MAX_WIDTH}×${MAX_HEIGHT}`);
    }
    // Always import as a new level so it can't silently overwrite an existing one.
    openLevel({ ...level, id: newLevelId() });
    setDirty(true);
    showFlash(`Imported “${level.name}”. Save to keep it.`);
  } catch (err) {
    showFlash(`Couldn't import ${file.name}: ${err.message}`, 'error');
  }
}

// --- rendering -------------------------------------------------------------

function resizeCanvas() {
  canvas.width = width() * TILE_SIZE;
  canvas.height = height() * TILE_SIZE;
  fitCanvas(canvas, stage.clientWidth, stage.clientHeight);
  render();
}

function render() {
  drawLevel(ctx, sprites, doc.tiles);
  for (const robot of doc.robots) drawSprite(ctx, sprites, 'robot', robot.x, robot.y);
  if (doc.player) drawSprite(ctx, sprites, 'player', doc.player.x, doc.player.y);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < width(); x++) {
    ctx.moveTo(x * TILE_SIZE + 0.5, 0);
    ctx.lineTo(x * TILE_SIZE + 0.5, canvas.height);
  }
  for (let y = 1; y < height(); y++) {
    ctx.moveTo(0, y * TILE_SIZE + 0.5);
    ctx.lineTo(canvas.width, y * TILE_SIZE + 0.5);
  }
  ctx.stroke();

  if (hover) {
    ctx.strokeStyle = '#7ff9ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(hover.x * TILE_SIZE + 1, hover.y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
  }
}

function updateStatus() {
  if (!doc) return;
  const gold = doc.tiles.flat().filter((t) => t === Tile.GOLD).length;
  const parts = [`${width()}×${height()}`, `${gold} gold`, `${doc.robots.length} robots`];
  if (hover) parts.push(`cursor ${hover.x},${hover.y}`);
  if (dirty) parts.push('unsaved changes');

  const warnings = [];
  if (!doc.player) warnings.push('no player start');
  if (gold === 0) warnings.push('no gold, so the level can’t be won');

  const spans = [document.createTextNode(parts.join(' · '))];
  if (warnings.length) spans.push(span(` · ⚠ ${warnings.join(', ')}`, 'warn'));
  if (flash) spans.push(span(` · ${flash.text}`, flash.kind));
  statusEl.replaceChildren(...spans);
}

function span(text, className) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

let flashTimer;
function showFlash(text, kind = '') {
  flash = { text, kind };
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flash = null;
    updateStatus();
  }, 4000);
  updateStatus();
}

function syncInputs() {
  nameInput.value = doc.name;
  widthInput.value = width();
  heightInput.value = height();
  populateSaved();
}

function buildPalette() {
  const palette = $('#palette');
  TOOLS.forEach((t, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.tool = t.id;
    button.setAttribute('aria-pressed', String(t === tool));

    const preview = document.createElement('canvas');
    preview.width = preview.height = TILE_SIZE;
    const pctx = preview.getContext('2d');
    drawLevel(pctx, sprites, [[t.tile ?? Tile.FLOOR]]);
    if (t.sprite) drawSprite(pctx, sprites, t.sprite, 0, 0);
    else drawTile(pctx, sprites, t.tile, 0, 0);

    const hotkey = span(HOTKEYS[i], 'hotkey');
    button.append(preview, t.label, hotkey);
    button.addEventListener('click', () => selectTool(t));
    palette.append(button);
  });
}

function selectTool(next) {
  tool = next;
  for (const button of document.querySelectorAll('#palette button')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool.id));
  }
}

// --- input -----------------------------------------------------------------

function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor(((e.clientX - rect.left) / rect.width) * width());
  const y = Math.floor(((e.clientY - rect.top) / rect.height) * height());
  return x >= 0 && y >= 0 && x < width() && y < height() ? { x, y } : null;
}

function cellsBetween(from, to) {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: Math.round(from.x + ((to.x - from.x) * i) / (steps || 1)),
    y: Math.round(from.y + ((to.y - from.y) * i) / (steps || 1)),
  }));
}

canvas.addEventListener('pointerdown', (e) => {
  const cell = cellFromEvent(e);
  if (!cell) return;
  paintTool = e.button === 2 ? ERASER : tool;
  canvas.setPointerCapture(e.pointerId);
  hover = cell;
  paint(cell.x, cell.y, paintTool);
});

canvas.addEventListener('pointermove', (e) => {
  const cell = cellFromEvent(e);
  if (cell?.x !== hover?.x || cell?.y !== hover?.y) {
    // Fill in every cell between pointer events so fast drags don't leave gaps.
    if (cell && paintTool) {
      for (const p of cellsBetween(hover ?? cell, cell)) paint(p.x, p.y, paintTool);
    }
    hover = cell;
    render();
    updateStatus();
  }
});

const stopPainting = () => (paintTool = null);
canvas.addEventListener('pointerup', stopPainting);
canvas.addEventListener('pointercancel', stopPainting);
canvas.addEventListener('pointerleave', () => {
  hover = null;
  render();
  updateStatus();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

nameInput.addEventListener('input', () => {
  doc.name = nameInput.value;
  setDirty(true);
});

$('#resize').addEventListener('click', () => {
  const clamp = (value, max) => Math.min(max, Math.max(MIN_SIZE, Math.round(Number(value)) || MIN_SIZE));
  const w = clamp(widthInput.value, MAX_WIDTH);
  const h = clamp(heightInput.value, MAX_HEIGHT);
  widthInput.value = w;
  heightInput.value = h;
  if (w !== width() || h !== height()) resizeLevel(w, h);
});

$('#border').addEventListener('click', addBorder);

$('#clear').addEventListener('click', () => {
  if (!confirm('Clear the whole map?')) return;
  const blank = parseLevel(createBlankLevel(width(), height()));
  Object.assign(doc, blank);
  setDirty(true);
  render();
});

$('#new').addEventListener('click', () => {
  if (confirmDiscard()) openLevel(createBlankLevel());
});

$('#open').addEventListener('click', () => {
  const level = findLevel(savedSelect.value);
  if (!level || !confirmDiscard()) return;
  // Built-in levels open as a copy so they're never overwritten.
  openLevel(level, { asCopy: Boolean(level.builtin) });
});
savedSelect.addEventListener('dblclick', () => $('#open').click());

$('#delete').addEventListener('click', () => {
  const level = findLevel(savedSelect.value);
  if (!level) return;
  if (level.builtin) {
    showFlash('Built-in levels can’t be deleted.', 'warn');
    return;
  }
  if (!confirm(`Delete “${level.name}”? This can’t be undone.`)) return;
  deleteCustomLevel(level.id);
  if (level.id === doc.id) setDirty(true);
  populateSaved();
  showFlash(`Deleted “${level.name}”.`);
});

$('#save').addEventListener('click', save);

$('#play').addEventListener('click', () => {
  if (save()) location.href = `index.html?level=${encodeURIComponent(doc.id)}`;
});

$('#export').addEventListener('click', exportLevel);

$('#import').addEventListener('change', (e) => {
  const [file] = e.target.files;
  if (file && confirmDiscard()) importLevel(file);
  e.target.value = '';
});

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
    return;
  }
  if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
  const index = HOTKEYS.indexOf(e.key);
  if (index !== -1) selectTool(TOOLS[index]);
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

window.addEventListener('resize', () => fitCanvas(canvas, stage.clientWidth, stage.clientHeight));

// --- boot ------------------------------------------------------------------

buildPalette();
const requested = findLevel(new URLSearchParams(location.search).get('level'));
openLevel(requested ?? createBlankLevel(), { asCopy: Boolean(requested?.builtin) });
