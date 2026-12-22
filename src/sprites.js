const SPRITE_SOURCES = {
  wall: 'assets/wall.gif',
  player: 'assets/man.gif',
  robot: 'assets/robot.gif',
  gold: 'assets/gold.gif',
  oxygen: 'assets/oxygen.gif',
  blueKey: 'assets/bluekey.gif',
  greenKey: 'assets/greenkey.gif',
  purpleKey: 'assets/purplekey.gif',
  gravel: 'assets/gravel_1.gif',
};

async function loadImage(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

export async function loadSprites() {
  const entries = await Promise.all(
    Object.entries(SPRITE_SOURCES).map(async ([name, src]) => [name, await loadImage(src)]),
  );
  return Object.fromEntries(entries);
}
