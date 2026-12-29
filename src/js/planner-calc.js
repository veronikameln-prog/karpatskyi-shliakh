// Логіка конструктора походу — чисті функції без DOM.
// Їх можна перевірити окремо (tests/planner-calc.test.js) і використати будь-де.

// Їжа на людину, кг сухої ваги: крупи, сублімати, горіхи, сир
const MEAL_KG = { breakfast: 0.15, lunch: 0.25, dinner: 0.2 };
// Літрів на людину з собою на початку дня — як у чек-листі на tips.html
const WATER_L = 1.5;

export const LIMITS = {
  days: { min: 1, max: 7 },
  people: { min: 1, max: 10 },
};

export const STAY_LABELS = { tent: 'Намет', hut: 'Колиба', hotel: 'Готель' };

/**
 * Перевіряє одне числове поле. Приймає рядок з input (або число).
 * Повертає { value } або { error } з людським поясненням.
 */
export function parseCount(raw, field) {
  const { min, max } = LIMITS[field];
  const text = String(raw ?? '').trim().replace(',', '.');
  const unit = field === 'days' ? 'днів' : 'людей';

  if (text === '') {
    return { error: field === 'days' ? 'Вкажи кількість днів.' : 'Вкажи, скільки вас буде.' };
  }
  // Лише цифри (з можливим мінусом і дробовою частиною) — без «2д», «e5», «0x10»
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return { error: 'Тут потрібне число, наприклад 2.' };
  }
  const value = Number(text);
  if (!Number.isInteger(value)) {
    return { error: `Кількість ${unit} – тільки ціле число.` };
  }
  if (value <= 0) {
    return {
      error: field === 'days'
        ? 'Похід триває щонайменше 1 день.'
        : 'У поході має бути щонайменше 1 людина.',
    };
  }
  if (value > max) {
    return {
      error: field === 'days'
        ? `Понад ${max} днів – це вже експедиція. Поділи її на кілька походів.`
        : `Групу понад ${max} людей краще поділити: кожна йде за своїм планом.`,
    };
  }
  if (value < min) return { error: `Мінімум – ${min}.` };
  return { value };
}

/**
 * Перевіряє всі параметри форми.
 * @returns {{ ok: boolean, errors: Record<string,string>, values: object }}
 */
export function validateTrip(input) {
  const errors = {};
  const values = {
    region: input.region || 'any',
    difficulty: ['easy', 'medium', 'hard'].includes(input.difficulty) ? input.difficulty : 'easy',
    stay: STAY_LABELS[input.stay] ? input.stay : 'hut',
  };

  const days = parseCount(input.days, 'days');
  if (days.error) errors.days = days.error;
  else values.days = days.value;

  const people = parseCount(input.people, 'people');
  if (people.error) errors.people = people.error;
  else values.people = people.value;

  return { ok: Object.keys(errors).length === 0, errors, values };
}

/** Адреса конструктора з цими параметрами; route — маршрут, який людина обрала серед варіантів */
export function plannerUrl({ region, days, people, difficulty, stay }, route) {
  return `planner.html?${new URLSearchParams({ region, days, people, difficulty, stay, ...(route && { route }) })}`;
}

const LEVELS = ['easy', 'medium', 'hard'];

/**
 * Підбирає маршрути: регіон, складність і тривалість не довша за похід.
 * Якщо нічого не знайшлося — поступово послаблює фільтр. Перший у списку підходить найкраще:
 * найближча складність (за рівної відстані — легша), далі той, що займає більше з обраних днів.
 * @returns {{ routes: object[], relaxed: null | 'difficulty' | 'region' }}
 */
export function matchRoutes(routes, { region, difficulty, days }) {
  const inRegion = (r) => region === 'any' || r.region === region;
  const gap = (r) => Math.abs(LEVELS.indexOf(r.difficulty) - LEVELS.indexOf(difficulty));
  const best = (list) => [...list].sort((a, b) =>
    gap(a) - gap(b) || LEVELS.indexOf(a.difficulty) - LEVELS.indexOf(b.difficulty) || b.days - a.days);
  const fits = routes.filter((r) => r.days <= days);

  const exact = fits.filter((r) => inRegion(r) && r.difficulty === difficulty);
  if (exact.length) return { routes: best(exact), relaxed: null };

  const anyDifficulty = fits.filter(inRegion);
  if (anyDifficulty.length) return { routes: best(anyDifficulty), relaxed: 'difficulty' };

  const elsewhere = fits.filter((r) => r.difficulty === difficulty);
  return { routes: best(elsewhere.length ? elsewhere : fits), relaxed: 'region' };
}

/** Що взяти: особисте кожному і спільне на групу. */
function packingList({ nights, people, stay }, route) {
  const outdoors = nights > 0 && stay !== 'hotel';
  const each = [
    nights === 0 ? 'Рюкзак 20–30 л' : stay === 'tent' ? 'Рюкзак 50–70 л' : 'Рюкзак 30–40 л',
    'Трекінгові черевики', 'Вітрівка', 'Теплий фліс', 'Шапка й рукавички', 'Запасні шкарпетки', 'Ліхтарик',
  ];
  if (outdoors) each.push('Спальник', 'Килимок', 'Миска, ложка й кухоль');
  if (nights > 0) each.push('Змінний одяг');
  if (route.difficulty === 'hard') each.push('Трекінгові палиці');

  const shared = ['Аптечка', 'Карта офлайн', 'Повербанк', 'Пакет для сміття'];
  if (outdoors) shared.unshift('Пальник, газ і казанок');
  if (outdoors && stay === 'tent') {
    const tents = Math.ceil(people / 3);
    shared.unshift(tents === 1 ? 'Намет' : `Намети: ${tents} тримісні`);
  }
  return { each, shared };
}

/**
 * План походу для маршруту. Приймає вже перевірені значення (validateTrip).
 * @returns {{ nights, water: {perPerson, group}, food: {breakfasts, lunches, dinners, kg}, packing: {each, shared}, notes: {type, text}[] }}
 */
export function buildPlan({ days, people, stay }, route) {
  const nights = days - 1;
  // У готелі снідають і вечеряють на місці, тож із собою — лише обіди
  const cooked = stay === 'hotel' ? 0 : nights * people;
  const lunches = days * people;
  const kg = cooked * (MEAL_KG.breakfast + MEAL_KG.dinner) + lunches * MEAL_KG.lunch;
  const notes = [];

  if (route.difficulty === 'hard' && people === 1) {
    notes.push({ type: 'warning', text: 'Не варто йти на складний маршрут самому. Знайди компанію або обери легший.' });
  } else if (people === 1) {
    notes.push({ type: 'tip', text: 'Ідеш наодинці – залиш близьким цей план і час, коли повернешся.' });
  }
  if (stay === 'hotel' && route.days > 1) {
    notes.push({ type: 'warning', text: 'Готелі є лише в селах унизу, а цей маршрут ночує в горах. Візьми намет або шукай колибу.' });
  }
  if (stay === 'hut' && route.days > 1) {
    notes.push({ type: 'tip', text: 'Колиби є не всюди й бувають зайняті. Дізнайся про місце заздалегідь або візьми намет про запас.' });
  }
  if (stay === 'tent' && nights > 0) {
    notes.push({ type: 'tip', text: 'У національних парках став намет лише в дозволених місцях.' });
  }
  if (route.days < days) {
    notes.push({ type: 'info', text: 'Маршрут коротший за твій похід. Вільний час лиши на негоду, відпочинок або ще одну прогулянку.' });
  }

  return {
    nights,
    water: { perPerson: WATER_L, group: WATER_L * people },
    food: { breakfasts: cooked, lunches, dinners: cooked, kg: Math.round(kg * 10) / 10 },
    packing: packingList({ nights, people, stay }, route),
    notes,
  };
}
