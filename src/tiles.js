// Numeric tile codes kept from the original map format.
export const Tile = Object.freeze({
  FLOOR: 0,
  WALL: 1,
  GOLD: 2,
  OXYGEN: 3,
  BLUE_DOOR: 4,
  GREEN_DOOR: 5,
  PURPLE_DOOR: 6,
  BLUE_KEY: 14,
  GREEN_KEY: 15,
  PURPLE_KEY: 16,
});

export const DOOR_FOR_KEY = Object.freeze({
  [Tile.BLUE_KEY]: Tile.BLUE_DOOR,
  [Tile.GREEN_KEY]: Tile.GREEN_DOOR,
  [Tile.PURPLE_KEY]: Tile.PURPLE_DOOR,
});

export const DOOR_COLORS = Object.freeze({
  [Tile.BLUE_DOOR]: '#2f5bff',
  [Tile.GREEN_DOOR]: '#1fa83a',
  [Tile.PURPLE_DOOR]: '#9b2fd6',
});

export const isDoor = (tile) => tile in DOOR_COLORS;
export const isKey = (tile) => tile in DOOR_FOR_KEY;
export const isSolid = (tile) => tile === Tile.WALL || isDoor(tile);
