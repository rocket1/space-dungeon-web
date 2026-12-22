import { Tile, DOOR_COLORS, isDoor } from './tiles.js';

export const TILE_SIZE = 20;

const TILE_SPRITES = {
  [Tile.WALL]: 'wall',
  [Tile.GOLD]: 'gold',
  [Tile.OXYGEN]: 'oxygen',
  [Tile.BLUE_KEY]: 'blueKey',
  [Tile.GREEN_KEY]: 'greenKey',
  [Tile.PURPLE_KEY]: 'purpleKey',
};

export function drawTile(ctx, sprites, tile, x, y) {
  const px = x * TILE_SIZE;
  const py = y * TILE_SIZE;
  if (isDoor(tile)) {
    ctx.fillStyle = DOOR_COLORS[tile];
    ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 2.5, py + 2.5, TILE_SIZE - 5, TILE_SIZE - 5);
    return;
  }
  const sprite = sprites[TILE_SPRITES[tile]];
  if (sprite) ctx.drawImage(sprite, px, py, TILE_SIZE, TILE_SIZE);
}

export function drawSprite(ctx, sprites, name, x, y) {
  ctx.drawImage(sprites[name], x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
}

export function drawLevel(ctx, sprites, tiles) {
  ctx.fillStyle = ctx.createPattern(sprites.gravel, 'repeat');
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  tiles.forEach((row, y) => row.forEach((tile, x) => drawTile(ctx, sprites, tile, x, y)));
}

// Scale the canvas up to fill the space, snapping to whole multiples once it's at least 2x.
export function fitCanvas(canvas, maxWidth, maxHeight) {
  let scale = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);
  if (scale >= 2) scale = Math.floor(scale);
  canvas.style.width = `${Math.floor(canvas.width * scale)}px`;
  canvas.style.height = `${Math.floor(canvas.height * scale)}px`;
}
