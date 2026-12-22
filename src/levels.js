import { Tile } from './tiles.js';

const STORAGE_KEY = 'spaceDungeon.levels.v1';

// Levels are stored as rows of characters so saved/exported JSON stays readable.
const CHAR_FOR_TILE = {
  [Tile.FLOOR]: '.',
  [Tile.WALL]: '#',
  [Tile.GOLD]: '$',
  [Tile.OXYGEN]: 'o',
  [Tile.BLUE_DOOR]: 'B',
  [Tile.GREEN_DOOR]: 'G',
  [Tile.PURPLE_DOOR]: 'P',
  [Tile.BLUE_KEY]: 'b',
  [Tile.GREEN_KEY]: 'g',
  [Tile.PURPLE_KEY]: 'p',
};
const TILE_FOR_CHAR = Object.fromEntries(
  Object.entries(CHAR_FOR_TILE).map(([tile, char]) => [char, Number(tile)]),
);
const PLAYER_CHAR = '@';
const ROBOT_CHAR = 'R';

// The original hand-built maze. Walking off an open edge tile wraps to the opposite edge.
export const DEFAULT_LEVEL = Object.freeze({
  id: 'classic',
  name: 'Classic',
  builtin: true,
  rows: [
    '##############################',
    '#$..$.o......$##$..$#RR.....$#',
    '#.#..#....$#..##.#..#....$#..#',
    '#o.#.#.#####..##.##.#.#####..#',
    '#RR..#.#o.$#..#o....#.#..$#..#',
    '##.###.#...#..###.###.#...#..#',
    '#..#.....####.....#.....####.#',
    '#o##..#..#..#.##.##..#..PooP.#',
    '#######..#..##$#############.#',
    '#$..$#o......$.#$..$#........#',
    '#.##.#....$#...#.##.#....$#..#',
    '#o##.#.#####..##..#.#.#####..#',
    '.....#.#o.$#.@#o....#.#..$#..#',
    '##.###.#...#..###P###.#...#g.#',
    '#..#.....####.....#.....####.#',
    '#$##..#..#b.#.##.##..#..#oo#.#',
    '#..#..#..G.$#.##..#..#....$#.#',
    '##.#$.#######.###.#$.#######..',
    '#..#.....#........#.....#....#',
    '#$######.#.####..######B#.####',
    '#.#..$#..#..#$#..#..$#..B....#',
    '#...#....#$...#R.B.#...p#$..o#',
    '##############################',
  ],
});

export function parseLevel({ rows }) {
  const robots = [];
  let player = null;
  const tiles = rows.map((row, y) =>
    [...row].map((char, x) => {
      if (char === PLAYER_CHAR) {
        player = { x, y };
        return Tile.FLOOR;
      }
      if (char === ROBOT_CHAR) {
        robots.push({ x, y });
        return Tile.FLOOR;
      }
      return TILE_FOR_CHAR[char] ?? Tile.FLOOR;
    }),
  );
  return { tiles, player, robots };
}

export function serializeLevel({ tiles, player, robots }) {
  const grid = tiles.map((row) => row.map((tile) => CHAR_FOR_TILE[tile] ?? '.'));
  for (const robot of robots) grid[robot.y][robot.x] = ROBOT_CHAR;
  if (player) grid[player.y][player.x] = PLAYER_CHAR;
  return grid.map((row) => row.join(''));
}

export const newLevelId = () =>
  crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function createBlankLevel(width = 30, height = 23) {
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) =>
      x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : '.',
    ),
  );
  rows[Math.floor(height / 2)][Math.floor(width / 2)] = PLAYER_CHAR;
  return { id: newLevelId(), name: 'Untitled level', rows: rows.map((row) => row.join('')) };
}

// Coerce untrusted data (localStorage, imported files) into a valid level, or null.
export function normalizeLevel(raw) {
  if (!raw || !Array.isArray(raw.rows) || raw.rows.length === 0) return null;
  const rows = raw.rows.map(String);
  const width = Math.max(...rows.map((row) => row.length));
  if (width === 0) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newLevelId(),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Untitled level',
    rows: rows.map((row) => row.padEnd(width, '.')),
  };
}

export function loadCustomLevels() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(data) ? data.map(normalizeLevel).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function writeCustomLevels(levels) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(levels));
}

export function saveCustomLevel(level) {
  const levels = loadCustomLevels();
  const index = levels.findIndex((l) => l.id === level.id);
  if (index === -1) levels.push(level);
  else levels[index] = level;
  writeCustomLevels(levels);
}

export function deleteCustomLevel(id) {
  writeCustomLevels(loadCustomLevels().filter((l) => l.id !== id));
}

export const getAllLevels = () => [DEFAULT_LEVEL, ...loadCustomLevels()];

export const findLevel = (id) => getAllLevels().find((l) => l.id === id);
