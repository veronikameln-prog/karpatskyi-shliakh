// Підйом на головній і сторінках маршрутів: чиста математика без DOM і three.js (перевіряється в tests/ascent-path.test.js).
/** Висоти (м) зеленої стежки Заросляк — Говерла через рівні відрізки. Ті самі, що в data/relief/home.json. */
export const PROFILE = [1263, 1283, 1292, 1297, 1316, 1342, 1363, 1389, 1414, 1421, 1445, 1469, 1497, 1516, 1540, 1581, 1644, 1718, 1749, 1783, 1822, 1876, 1912, 1967, 2061];

/** Панелі тексту: from — частка підйому (0…1), з якої панель стає активною. Нульова — заголовок сайту. */
export const PANELS = [
  { from: -1 },
  { from: 0.02 }, // Заросляк
  { from: 0.2 }, // ліс
  { from: 0.56 }, // полонина, від 1540 м
  { from: 0.88 }, // вершина
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Прокрутка секції (0…1) → частка пройденої стежки (0…1): на початку й на вершині є пауза, щоб прочитати текст. */
export const climbAt = (progress) => clamp01((progress - 0.08) / 0.8);

/** Обернена дія: куди прокрутити, щоб побачити панель (середина її відрізка, вершина — самий верх). */
export function progressForPanel(index, panels = PANELS) {
  if (index <= 0) return 0;
  const next = panels[index + 1];
  const climb = next ? panels[index].at ?? (panels[index].from + next.from) / 2 : 1;
  return next ? 0.08 + climb * 0.8 : 0.94;
}

/** Частка пройденої стежки → висота, м. */
export function altitudeAt(climb, profile = PROFILE) {
  const at = clamp01(climb) * (profile.length - 1);
  const i = Math.min(profile.length - 2, Math.floor(at));
  return Math.round(profile[i] + (profile[i + 1] - profile[i]) * (at - i));
}

export function panelAt(climb, panels = PANELS) {
  let index = 0;
  panels.forEach((panel, i) => {
    if (climb >= panel.from) index = i;
  });
  return index;
}

/** Погода дорогою на Говерлу: що вище, то суворіше. Сніг і туман у сцені з'являються на тих самих висотах (ascent-scene.js). */
export function weatherAt(altitude) {
  if (altitude < 1540) return 'тихо, пахне смерекою';
  if (altitude < 1740) return 'відкрито й вітряно';
  return altitude < 2000 ? 'туман і сніг' : 'вітер розганяє туман';
}
