import { Tile, DOOR_FOR_KEY, isKey, isSolid } from './tiles.js';
import { TILE_SIZE, drawLevel, drawSprite } from './render.js';
import { parseLevel } from './levels.js';

const ROBOT_STEP_MS = 300;
const ROBOT_KEEP_HEADING = 0.5; // chance a robot keeps going straight at a junction
const OXYGEN_MAX = 100;
const OXYGEN_CRITICAL = 20;
const OXYGEN_REFILL = 25;
const OXYGEN_DRAIN_MS = 1000;
const MOVE_DELAY_MS = 180; // pause before a held direction starts repeating
const MOVE_REPEAT_MS = 100;
const BOLT_STEP_MS = 30;
const SHOT_COOLDOWN_MS = 280;
const MAX_FRAME_MS = 100;

export const Dir = Object.freeze({
  UP: Object.freeze({ x: 0, y: -1 }),
  DOWN: Object.freeze({ x: 0, y: 1 }),
  LEFT: Object.freeze({ x: -1, y: 0 }),
  RIGHT: Object.freeze({ x: 1, y: 0 }),
});
const ALL_DIRS = Object.values(Dir);

const KEY_DIRS = {
  ArrowUp: Dir.UP,
  KeyW: Dir.UP,
  ArrowDown: Dir.DOWN,
  KeyS: Dir.DOWN,
  ArrowLeft: Dir.LEFT,
  KeyA: Dir.LEFT,
  ArrowRight: Dir.RIGHT,
  KeyD: Dir.RIGHT,
};
const FIRE_KEYS = new Set(['Space', 'KeyF']);
const PAUSE_KEYS = new Set(['KeyP', 'Escape']);

const isReverse = (a, b) => a.x === -b.x && a.y === -b.y;
const pick = (items) => items[Math.floor(Math.random() * items.length)];

/**
 * Runs one level. Emits:
 *  - `hud`    { gold, goldTotal, kills, oxygen, oxygenMax, critical }
 *  - `status` { status: 'playing' | 'paused' | 'won' | 'dead', message }
 */
export class Game extends EventTarget {
  #ctx;
  #sprites;
  #heldDirs = [];
  #fireHeld = false;
  #running = false;
  #lastTime = 0;

  constructor(canvas, sprites) {
    super();
    this.canvas = canvas;
    this.#ctx = canvas.getContext('2d');
    this.#sprites = sprites;
  }

  load(level) {
    const { tiles, player, robots } = parseLevel(level);
    this.level = level;
    this.tiles = tiles;
    this.width = tiles[0].length;
    this.height = tiles.length;
    this.player = { ...(player ?? this.#firstOpenTile()), facing: Dir.RIGHT };
    this.robots = robots.map((r) => ({ ...r, dir: pick(ALL_DIRS), alive: true }));
    this.bolts = [];
    this.explosions = [];
    this.gold = 0;
    this.goldTotal = tiles.flat().filter((t) => t === Tile.GOLD).length;
    this.kills = 0;
    this.oxygen = OXYGEN_MAX;
    this.timers = { robot: ROBOT_STEP_MS, oxygen: OXYGEN_DRAIN_MS, move: 0, shot: 0 };
    this.#heldDirs = [];
    this.#fireHeld = false;

    this.canvas.width = this.width * TILE_SIZE;
    this.canvas.height = this.height * TILE_SIZE;
    this.#setStatus('playing');
    this.#emitHud();
  }

  start() {
    if (this.#running) return;
    this.#running = true;
    window.addEventListener('keydown', this.#onKeyDown);
    window.addEventListener('keyup', this.#onKeyUp);
    window.addEventListener('blur', this.#releaseKeys);
    this.#lastTime = performance.now();
    requestAnimationFrame(this.#frame);
  }

  togglePause() {
    if (this.status === 'playing') this.#setStatus('paused', 'Press P to resume.');
    else if (this.status === 'paused') this.#setStatus('playing');
  }

  // --- input ---------------------------------------------------------------

  #onKeyDown = (e) => {
    if (PAUSE_KEYS.has(e.code)) {
      this.togglePause();
      return;
    }
    const dir = KEY_DIRS[e.code];
    if (dir) {
      e.preventDefault();
      if (e.repeat) return;
      this.#heldDirs = [...this.#heldDirs.filter((d) => d !== dir), dir];
      if (this.status === 'playing') {
        this.#tryMove(dir);
        this.timers.move = MOVE_DELAY_MS;
      }
    } else if (FIRE_KEYS.has(e.code)) {
      e.preventDefault();
      this.#fireHeld = true;
      // Fire on press too, so a tap shorter than a frame still shoots.
      if (!e.repeat) this.#tryFire();
    }
  };

  #onKeyUp = (e) => {
    const dir = KEY_DIRS[e.code];
    if (dir) this.#heldDirs = this.#heldDirs.filter((d) => d !== dir);
    else if (FIRE_KEYS.has(e.code)) this.#fireHeld = false;
  };

  #releaseKeys = () => {
    this.#heldDirs = [];
    this.#fireHeld = false;
  };

  // --- simulation ----------------------------------------------------------

  #frame = (now) => {
    const dt = Math.min(now - this.#lastTime, MAX_FRAME_MS);
    this.#lastTime = now;
    this.#update(dt);
    this.#render();
    requestAnimationFrame(this.#frame);
  };

  #update(dt) {
    this.#updateExplosions(dt);
    if (this.status !== 'playing') return;
    const t = this.timers;

    const dir = this.#heldDirs.at(-1);
    if (dir) {
      t.move -= dt;
      if (t.move <= 0) {
        this.#tryMove(dir);
        t.move = MOVE_REPEAT_MS;
      }
    }

    t.shot -= dt;
    if (this.#fireHeld) this.#tryFire();

    for (const bolt of this.bolts) {
      bolt.timer -= dt;
      while (bolt.alive && bolt.timer <= 0) {
        this.#stepBolt(bolt);
        bolt.timer += BOLT_STEP_MS;
      }
    }
    this.bolts = this.bolts.filter((b) => b.alive);

    t.robot -= dt;
    if (t.robot <= 0) {
      t.robot += ROBOT_STEP_MS;
      for (const robot of this.robots) {
        if (this.status !== 'playing') break;
        this.#stepRobot(robot);
      }
      this.robots = this.robots.filter((r) => r.alive);
    }

    t.oxygen -= dt;
    if (t.oxygen <= 0 && this.status === 'playing') {
      t.oxygen += OXYGEN_DRAIN_MS;
      this.oxygen -= 1;
      this.#emitHud();
      if (this.oxygen <= 0) this.#die('You ran out of oxygen.');
    }
  }

  #tryMove(dir) {
    const p = this.player;
    p.facing = dir;
    const to = this.#neighbor(p.x, p.y, dir);
    if (!to || isSolid(this.tiles[to.y][to.x])) return;
    p.x = to.x;
    p.y = to.y;
    if (this.#robotAt(to.x, to.y)) {
      this.#die('You walked straight into a robot.');
      return;
    }
    this.#collect(to.x, to.y);
  }

  #collect(x, y) {
    const tile = this.tiles[y][x];
    if (tile === Tile.GOLD) {
      this.gold += 1;
    } else if (tile === Tile.OXYGEN) {
      this.oxygen = Math.min(OXYGEN_MAX, this.oxygen + OXYGEN_REFILL);
    } else if (isKey(tile)) {
      const door = DOOR_FOR_KEY[tile];
      for (const row of this.tiles) row.forEach((t, i) => t === door && (row[i] = Tile.FLOOR));
    } else {
      return;
    }
    this.tiles[y][x] = Tile.FLOOR;
    this.#emitHud();
    if (this.goldTotal > 0 && this.gold >= this.goldTotal) {
      this.#setStatus('won', `All ${this.goldTotal} space gold collected. Robots zapped: ${this.kills}.`);
    }
  }

  #tryFire() {
    if (this.status !== 'playing' || this.timers.shot > 0) return;
    this.timers.shot = SHOT_COOLDOWN_MS;
    const { x, y, facing } = this.player;
    const bolt = { x, y, dir: facing, timer: BOLT_STEP_MS, alive: true };
    // Step once right away so point-blank shots land before a robot can move in.
    this.#stepBolt(bolt);
    if (bolt.alive) this.bolts.push(bolt);
  }

  #stepBolt(bolt) {
    const nx = bolt.x + bolt.dir.x;
    const ny = bolt.y + bolt.dir.y;
    if (!this.#inBounds(nx, ny) || isSolid(this.tiles[ny][nx])) {
      bolt.alive = false;
      this.#explode(bolt.x + 0.5 + bolt.dir.x * 0.5, bolt.y + 0.5 + bolt.dir.y * 0.5, 0.35, 180);
      return;
    }
    bolt.x = nx;
    bolt.y = ny;
    const robot = this.#robotAt(nx, ny);
    if (robot) {
      bolt.alive = false;
      this.#destroyRobot(robot);
    }
  }

  #stepRobot(robot) {
    if (!robot.alive) return;
    const options = ALL_DIRS.map((dir) => ({ dir, to: this.#neighbor(robot.x, robot.y, dir) })).filter(
      ({ to }) => to && !isSolid(this.tiles[to.y][to.x]),
    );
    if (options.length === 0) return;

    const ahead = options.filter(({ dir }) => !isReverse(dir, robot.dir));
    const straight = ahead.find(({ dir }) => dir === robot.dir);
    const choice =
      straight && Math.random() < ROBOT_KEEP_HEADING ? straight : pick(ahead.length ? ahead : options);

    robot.dir = choice.dir;
    robot.x = choice.to.x;
    robot.y = choice.to.y;

    const bolt = this.bolts.find((b) => b.alive && b.x === robot.x && b.y === robot.y);
    if (bolt) {
      bolt.alive = false;
      this.#destroyRobot(robot);
    } else if (robot.x === this.player.x && robot.y === this.player.y) {
      this.#die('A robot got you.');
    }
  }

  #destroyRobot(robot) {
    robot.alive = false;
    this.kills += 1;
    this.#explode(robot.x + 0.5, robot.y + 0.5, 1, 400);
    this.#emitHud();
  }

  #die(message) {
    this.#explode(this.player.x + 0.5, this.player.y + 0.5, 1.4, 600);
    this.#setStatus('dead', message);
  }

  #explode(x, y, size, duration) {
    this.explosions.push({ x, y, size, duration, age: 0 });
  }

  #updateExplosions(dt) {
    for (const e of this.explosions) e.age += dt;
    this.explosions = this.explosions.filter((e) => e.age < e.duration);
  }

  // --- grid helpers --------------------------------------------------------

  #inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  #robotAt(x, y) {
    return this.robots.find((r) => r.alive && r.x === x && r.y === y);
  }

  #firstOpenTile() {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) if (!isSolid(this.tiles[y][x])) return { x, y };
    }
    return { x: 0, y: 0 };
  }

  // Walking off the map comes back in through the nearest open tile on the opposite edge.
  #neighbor(x, y, dir) {
    const nx = x + dir.x;
    const ny = y + dir.y;
    if (this.#inBounds(nx, ny)) return { x: nx, y: ny };
    if (dir.x !== 0) {
      const col = nx < 0 ? this.width - 1 : 0;
      return this.#nearestOpen(y, this.height, (i) => ({ x: col, y: i }));
    }
    const row = ny < 0 ? this.height - 1 : 0;
    return this.#nearestOpen(x, this.width, (i) => ({ x: i, y: row }));
  }

  #nearestOpen(start, length, at) {
    for (let offset = 0; offset < length; offset++) {
      for (const i of [start - offset, start + offset]) {
        if (i < 0 || i >= length) continue;
        const p = at(i);
        if (!isSolid(this.tiles[p.y][p.x])) return p;
      }
    }
    return null;
  }

  // --- events --------------------------------------------------------------

  #setStatus(status, message = '') {
    this.status = status;
    if (status !== 'playing') this.#releaseKeys();
    this.dispatchEvent(new CustomEvent('status', { detail: { status, message } }));
  }

  #emitHud() {
    this.dispatchEvent(
      new CustomEvent('hud', {
        detail: {
          gold: this.gold,
          goldTotal: this.goldTotal,
          kills: this.kills,
          oxygen: this.oxygen,
          oxygenMax: OXYGEN_MAX,
          critical: this.oxygen <= OXYGEN_CRITICAL,
        },
      }),
    );
  }

  // --- rendering -----------------------------------------------------------

  #render() {
    const ctx = this.#ctx;
    drawLevel(ctx, this.#sprites, this.tiles);
    for (const robot of this.robots) drawSprite(ctx, this.#sprites, 'robot', robot.x, robot.y);
    if (this.status !== 'dead') this.#drawPlayer(ctx);
    this.#drawBolts(ctx);
    this.#drawExplosions(ctx);
  }

  #drawPlayer(ctx) {
    const { x, y, facing } = this.player;
    drawSprite(ctx, this.#sprites, 'player', x, y);
    // Blaster nub on the side the player is aiming.
    const cx = (x + 0.5) * TILE_SIZE + facing.x * 8;
    const cy = (y + 0.5) * TILE_SIZE + facing.y * 8;
    ctx.fillStyle = '#7ff9ff';
    ctx.fillRect(cx - 2, cy - 2, 4, 4);
  }

  #drawBolts(ctx) {
    if (this.bolts.length === 0) return;
    ctx.save();
    ctx.strokeStyle = '#d6fdff';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 10;
    for (const { x, y, dir } of this.bolts) {
      const cx = (x + 0.5) * TILE_SIZE;
      const cy = (y + 0.5) * TILE_SIZE;
      ctx.beginPath();
      ctx.moveTo(cx - dir.x * TILE_SIZE * 0.7, cy - dir.y * TILE_SIZE * 0.7);
      ctx.lineTo(cx + dir.x * TILE_SIZE * 0.3, cy + dir.y * TILE_SIZE * 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawExplosions(ctx) {
    ctx.save();
    for (const e of this.explosions) {
      const t = e.age / e.duration;
      const radius = e.size * TILE_SIZE * (0.3 + 0.7 * t);
      const cx = e.x * TILE_SIZE;
      const cy = e.y * TILE_SIZE;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = '#ff8a1f';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff4c2';
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
