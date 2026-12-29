// «Як мине похід» на сторінці маршруту: о котрій де будеш. Рахує збірка з профілю стежки (data/relief/climb-<id>.json),
// тож години завжди відповідають довжині й набору висоти маршруту.
import { climbPanels } from './climb-panels.mjs';

const START = 8; // вихід щодня о 08:00
const REST = 1.15; // короткі перепочинки в дорозі
const PAUSE = 0.75; // година на меті: поїсти й роздивитися
// Швидкість туриста з наплічником, як у позначках на альпійських стежках (DIN 33466)
const [FLAT, UP, DOWN] = [4, 300, 500]; // км/год, м угору й м униз за годину

const PHOTOS = {
  Говерла: 'see-summit.webp', 'Піп Іван': 'route-pip-ivan.jpg', Туркул: 'route-chornohora-traverse.webp', 'Хом\'як': 'route-khomiak.webp',
  Сивуля: 'route-syvulia.webp', Близниця: 'route-svydovets-traverse.webp', 'Озеро Герешаска': 'route-gereshaska.webp', Стій: 'route-stii.webp',
  Парашка: 'route-parashka.webp', 'Озеро Синевир': 'route-synevyr.jpg', 'Великий Верх': 'route-borzhava-traverse.webp', 'Водоспад Кам\'янка': 'route-kamianka.webp',
  Полонина: 'see-meadow.webp', 'Кам\'яні розсипи': 'region-gorgany.jpg', Петрос: 'how-regions.jpg', Ночівля: 'how-camp.jpg', 'Вирушаємо далі': 'hero-sunrise.webp',
};

/** Години ходьби від початку профілю до кожної його точки. */
export function walkHours(profile, lengthKm) {
  let up = 0;
  let down = 0;
  return profile.map((height, i) => {
    const step = i ? height - profile[i - 1] : 0;
    up += Math.max(0, step);
    down += Math.max(0, -step);
    const flat = (lengthKm * i) / (profile.length - 1) / FLAT;
    const steep = up / UP + down / DOWN;
    return (Math.max(flat, steep) + Math.min(flat, steep) / 2) * REST;
  });
}

const clock = (hours) => {
  const quarters = Math.round(hours * 4);
  return `${String(Math.floor(quarters / 4)).padStart(2, '0')}:${String((quarters % 4) * 15).padStart(2, '0')}`;
};

/** Дні походу: [[{ time, title, altitude, photo }, …], …]. Де саме ночувати, вирішує людина, тож висоти в ночівлі немає. */
export function dayPlan(route, climb) {
  const { profile, lengthKm, oneWay, stops } = climb;
  const last = profile.length - 1;
  const goal = stops.find((stop) => stop.goal) || stops[0];
  const there = walkHours(profile, lengthKm);
  const back = oneWay ? walkHours([...profile].reverse(), lengthKm) : [0];
  // Довжину маршруту в каталозі виміряно точніше за лінію на рельєфі, тож зводимо час до неї
  const scale = route.distanceKm / (oneWay ? lengthKm * 2 : lengthKm);
  const total = (there[last] + back.at(-1)) * scale + PAUSE;
  const at = (share) => there[Math.round(share * last)] * scale + (share > goal.at ? PAUSE : 0);

  const points = climbPanels(route, climb)
    .filter(({ title }) => title !== 'Ліс')
    .map(({ at: stop, from, title, altitude }, i) => ({ hours: i ? at(stop ?? from) : 0, title, altitude }));
  if (oneWay) points.push({ hours: total, title: points[0].title, altitude: profile[0], photo: 'alt-forest.webp' });

  const perDay = total / route.days;
  return Array.from({ length: route.days }, (_, day) => {
    const mine = points.filter(({ hours }) => Math.min(route.days - 1, Math.floor(hours / perDay)) === day);
    if (day) mine.unshift({ hours: day * perDay, title: 'Вирушаємо далі' });
    if (day < route.days - 1) mine.push({ hours: (day + 1) * perDay, title: 'Ночівля' });
    return mine.map(({ hours, title, altitude, photo }) => ({
      time: clock(START + hours - day * perDay),
      title,
      altitude,
      photo: `assets/img/photos/${photo || PHOTOS[title] || (route.id === 'hoverla' ? 'see-sign.webp' : `region-${route.region}.jpg`)}`,
    }));
  });
}
