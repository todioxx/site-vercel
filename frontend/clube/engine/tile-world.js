// Núcleo compartilhado: não depende do DOM, da Vercel nem da Cloudflare.
export const TILE_SIZE = 16;
export const FOOT_RADIUS = 5;
export const BLOCKING_TILES = '#fbWwhpLABCDTXYZ12345678';

export function createTileWorld({ rows, gardenRows, gardenOffset, collisionAt }) {
  const width = rows[0].length;
  const tileAt = (tx, ty) => {
    if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < 0 || ty < 0 || tx >= width) return '#';
    return (ty >= gardenOffset ? gardenRows[ty - gardenOffset]?.[tx] : rows[ty]?.[tx]) || '#';
  };
  const isBlockingTile = (tx, ty) => collisionAt?.(tx, ty) ?? BLOCKING_TILES.includes(tileAt(tx, ty));
  const isWalkable = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    for (const dx of [-FOOT_RADIUS, FOOT_RADIUS]) {
      for (const dy of [-FOOT_RADIUS / 2, FOOT_RADIUS / 2]) {
        if (isBlockingTile(Math.floor((x + dx) / TILE_SIZE), Math.floor((y + dy) / TILE_SIZE))) return false;
      }
    }
    return true;
  };
  return { rows, gardenRows, gardenOffset, width, tileAt, isBlockingTile, isWalkable };
}
