// Висоти місцевості: Terrain Tiles (Mapzen / AWS Open Data), формат Terrarium. Спільне для make-relief.mjs і make-climbs.mjs.
import { inflateSync } from 'node:zlib';

/** Висоти з PNG Terrarium (8 біт, RGB або RGBA, без черезрядковості). */
function decode(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[png[25]];
  if (png[24] !== 8 || !channels || png[28]) throw new Error('Неочікуваний формат PNG');
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? out[y * stride + i - channels] : 0;
      const b = y ? out[(y - 1) * stride + i] : 0;
      const c = y && i >= channels ? out[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[y * stride + i] = raw[y * (stride + 1) + 1 + i] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return (x, y) => {
    const i = y * stride + x * channels;
    return out[i] * 256 + out[i + 1] + out[i + 2] / 256 - 32768;
  };
}

const tiles = new Map();
function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!tiles.has(key)) {
    tiles.set(key, fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`).then(async (res) => {
      if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
      return decode(Buffer.from(await res.arrayBuffer()));
    }));
  }
  return tiles.get(key);
}

/** Висота в точці: середнє зважене чотирьох сусідніх пікселів. */
export async function elevation(z, lat, lng) {
  const scale = 2 ** z * 256;
  const rad = (lat * Math.PI) / 180;
  const px = ((lng + 180) / 360) * scale - 0.5;
  const py = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale - 0.5;
  const [x, y] = [Math.floor(px), Math.floor(py)];
  let sum = 0;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const at = await tile(z, (x + dx) >> 8, (y + dy) >> 8);
    sum += at((x + dx) & 255, (y + dy) & 255) * (dx ? px - x : 1 - px + x) * (dy ? py - y : 1 - py + y);
  }
  return sum;
}
