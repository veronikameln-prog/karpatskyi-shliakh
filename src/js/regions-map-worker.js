// Окремий потік 3D-карти регіонів (regions-map.js): рахує висоти, схили й малює озера на знімку, щоб сторінка не смикалася.

async function read(name, dir) {
  const response = await fetch(dir + name);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response;
}

/** Висоти в метрах із різниць між сусідами (так їх стискає scripts/make-regions-map.mjs). */
async function unpack(response, size) {
  const steps = new Int16Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const out = new Float32Array(steps.length);
  for (let i = 0; i < steps.length; i++) {
    const left = i % size ? out[i - 1] : 0,
      up = i >= size ? out[i - size] : 0,
      corner = i % size && i >= size ? out[i - size - 1] : 0;
    out[i] = steps[i] * 2 + left + up - corner;
  }
  return out;
}

/** Важке (висоти, схили, озера на знімку) рахує окремий потік, щоб карта не смикалася. */
function heavy({ id, meta, cx, cz, side, rings, SIZE, DIR }) {
  const trace = (c, line) => {
    c.beginPath();
    for (let i = 0; i < line.length; i += 2) c.lineTo(line[i] * side, line[i + 1] * side);
  };
  let cut = 0.25;
  const paint = async () => {
    const image = await createImageBitmap(await (await read(`map-${id}.webp`, DIR)).blob()),
      sheet = new OffscreenCanvas(side, side),
      c = sheet.getContext('2d');
    c.drawImage(image, 0, 0, side, side);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = '#2f7fa6';
    c.lineWidth = (side / 2048) * (id === 'all' ? 2.6 : Math.max(2.4, 40 / meta.half));
    meta.rivers.forEach((line) => {
      trace(c, line);
      c.stroke();
    });
    c.fillStyle = '#1f78b0';
    c.strokeStyle = '#1f78b0';
    c.lineWidth = (side / 2048) * 3;
    meta.lakes.forEach((line) => {
      trace(c, line);
      c.closePath();
      c.fill();
      c.stroke();
    });
    const tiny = new OffscreenCanvas(160, 160),
      t = tiny.getContext('2d');
    t.drawImage(image, 0, 0, 160, 160);
    const px = t.getImageData(0, 0, 160, 160).data,
      lights = [];
    for (let i = 0; i < px.length; i += 4) lights.push((px[i] * 0.33 + px[i + 1] * 0.57 + px[i + 2] * 0.1) / 255);
    // Скільки землі вкрито лісом, приблизно
    lights.sort((a, b) => a - b);
    cut = lights[Math.floor(lights.length * { all: 0.52, chornohora: 0.72, svydovets: 0.68, borzhava: 0.66, beskydy: 0.74, gorgany: 0.82 }[id])];
    return sheet.transferToImageBitmap();
  };
  const outline = () => {
    const sheet = new OffscreenCanvas(side, side),
      c = sheet.getContext('2d');
    c.fillStyle = '#000';
    c.fillRect(0, 0, side, side);
    rings.forEach((ring) => {
      trace(c, ring.fill);
      c.closePath();
      c.fillStyle = '#00f';
      c.fill();
    });
    c.globalCompositeOperation = 'lighter';
    rings
      .flatMap((ring) => ring.lines)
      .forEach((line) => {
        trace(c, line);
        c.strokeStyle = '#f00';
        c.lineWidth = (side / 2048) * 6;
        c.stroke();
        c.shadowColor = '#0f0';
        c.shadowBlur = (side / 2048) * 26;
        c.strokeStyle = '#0a0';
        c.stroke();
        c.shadowBlur = 0;
      });
    return sheet.transferToImageBitmap();
  };
  const land = async () => {
    const raw = await unpack(await read(`map-${id}.bin`, DIR), SIZE),
      from = raw.slice(); // прибираємо дрібні сходинки з даних
    for (let i = SIZE + 1; i < SIZE * (SIZE - 1) - 1; i++)
      raw[i] = from[i] * 0.52 + (from[i - 1] + from[i + 1] + from[i - SIZE] + from[i + SIZE]) * 0.12;
    const step = (2 * meta.reach) / (SIZE - 1),
      pos = new Float32Array(SIZE * SIZE * 3),
      slope = new Float32Array(SIZE * SIZE * 2),
      at = (r, c) => raw[Math.min(SIZE - 1, Math.max(0, r)) * SIZE + Math.min(SIZE - 1, Math.max(0, c))];
    for (let r = 0, i = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++, i++) {
        pos[i * 3] = cx + c * step - meta.reach;
        pos[i * 3 + 1] = raw[i];
        pos[i * 3 + 2] = cz + r * step - meta.reach;
        slope[i * 2] = (at(r, c - 1) - at(r, c + 1)) / (2 * step);
        slope[i * 2 + 1] = (at(r - 1, c) - at(r + 1, c)) / (2 * step);
      }
    const index = [],
      keep = meta.half * (id === 'all' ? 1.01 : 1.28);
    for (let r = 0; r < SIZE - 1; r++)
      for (let c = 0; c < SIZE - 1; c++) {
        if (id !== 'all' && Math.hypot(c * step - meta.reach, r * step - meta.reach) > keep) continue;
        const i = r * SIZE + c;
        index.push(i, i + SIZE, i + 1, i + 1, i + SIZE, i + SIZE + 1);
      }
    return { raw, pos, slope, index: Uint32Array.from(index), step, keep };
  };
  return Promise.all([land(), paint(), rings ? outline() : null]).then((parts) => [...parts, cut]);
}

onmessage = async ({ data }) => {
  try {
    const [land, sheet, rings, cut] = await heavy(data);
    postMessage({ id: data.id, land, sheet, rings, cut }, [
      land.raw.buffer,
      land.pos.buffer,
      land.slope.buffer,
      land.index.buffer,
      sheet,
      ...(rings ? [rings] : []),
    ]);
  } catch (error) {
    postMessage({ id: data.id, error: String(error) });
  }
};
