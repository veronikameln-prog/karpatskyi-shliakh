// Перевірка логіки конструктора походу: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCount, validateTrip, buildPlan, matchRoutes, plannerUrl } from '../src/js/planner-calc.js';

const { routes } = JSON.parse(readFileSync(new URL('../data/data.json', import.meta.url), 'utf8'));
const base = { region: 'any', difficulty: 'easy', stay: 'hut' };

test('edge cases введення: порожньо, текст, дроби, нуль, мінус, межі', () => {
  assert.match(parseCount('', 'days').error, /Вкажи/);
  assert.match(parseCount('   ', 'people').error, /Вкажи/);
  assert.match(parseCount('abc', 'days').error, /число/);
  assert.match(parseCount('2д', 'days').error, /число/);
  assert.match(parseCount('1e2', 'days').error, /число/);
  assert.match(parseCount('2.5', 'days').error, /ціле/);
  assert.match(parseCount('2,5', 'people').error, /ціле/);
  assert.match(parseCount('0', 'days').error, /щонайменше 1/);
  assert.match(parseCount('-3', 'people').error, /щонайменше 1/);
  assert.match(parseCount('8', 'days').error, /експедиція/);
  assert.match(parseCount('11', 'people').error, /поділити/);
  assert.equal(parseCount(' 7 ', 'days').value, 7);
  assert.equal(parseCount('10', 'people').value, 10);
});

test('validateTrip збирає помилки обох полів', () => {
  const r = validateTrip({ ...base, days: '0', people: '' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.days && r.errors.people);
});

const easyDay = { difficulty: 'easy', days: 1 };
const hardTraverse = { difficulty: 'hard', days: 3 };

test('їжа й вода: рахуємо на всю групу, дома снідають у перший день і вечеряють в останній', () => {
  const plan = buildPlan({ days: 2, people: 2, stay: 'tent' }, easyDay);
  assert.deepEqual(plan.food, { breakfasts: 2, lunches: 4, dinners: 2, kg: 1.7 });
  assert.deepEqual(plan.water, { perPerson: 1.5, group: 3 });

  // у готелі їдять на місці, з собою лише обіди
  assert.deepEqual(buildPlan({ days: 3, people: 1, stay: 'hotel' }, easyDay).food, { breakfasts: 0, lunches: 3, dinners: 0, kg: 0.8 });
});

test('речі залежать від ночівлі, групи й складності', () => {
  const oneDay = buildPlan({ days: 1, people: 2, stay: 'tent' }, easyDay).packing;
  assert.ok(!oneDay.each.includes('Спальник') && !oneDay.shared.includes('Намет'));

  const camp = buildPlan({ days: 3, people: 7, stay: 'tent' }, hardTraverse).packing;
  assert.ok(camp.each.includes('Спальник') && camp.each.includes('Трекінгові палиці'));
  assert.ok(camp.shared.includes('Намети: 3 тримісні'));

  const hotel = buildPlan({ days: 2, people: 2, stay: 'hotel' }, easyDay).packing;
  assert.ok(!hotel.each.includes('Спальник') && hotel.each.includes('Змінний одяг'));
});

test('попередження про ризиковані комбінації', () => {
  const has = (values, route, pattern) => buildPlan(values, route).notes.some((n) => pattern.test(n.text));
  assert.ok(has({ days: 3, people: 1, stay: 'tent' }, hardTraverse, /самому/));
  assert.ok(!has({ days: 3, people: 2, stay: 'tent' }, hardTraverse, /самому/));
  assert.ok(has({ days: 3, people: 2, stay: 'hotel' }, hardTraverse, /Готелі є лише/));
  assert.ok(has({ days: 2, people: 2, stay: 'hut' }, easyDay, /коротший/));
});

test('підбір маршрутів: точний збіг і тривалість не довша за похід', () => {
  const r = matchRoutes(routes, { region: 'gorgany', difficulty: 'easy', days: 1 });
  assert.equal(r.relaxed, null);
  assert.ok(r.routes.length > 0);
  assert.ok(r.routes.every((x) => x.region === 'gorgany' && x.difficulty === 'easy' && x.days <= 1));
});

test('підбір маршрутів: якщо збігу немає — послаблюємо фільтр', () => {
  // На Боржаві немає складних маршрутів
  const r = matchRoutes(routes, { region: 'borzhava', difficulty: 'hard', days: 7 });
  assert.equal(r.relaxed, 'difficulty');
  assert.ok(r.routes.every((x) => x.region === 'borzhava'));

  // Складний маршрут за 1 день не знайдеться ніде
  const none = matchRoutes(routes, { region: 'any', difficulty: 'hard', days: 1 });
  assert.notEqual(none.relaxed, null);
  // …а в регіоні, де одноденних немає взагалі, пропонуємо інший, а не порожній результат
  assert.ok(matchRoutes(routes, { region: 'svydovets', difficulty: 'hard', days: 1 }).routes.length > 0);
});

test('підбір маршрутів: новачкові першим не радимо складний траверс, а з рівних — довший', () => {
  const easy = matchRoutes(routes, { region: 'chornohora', difficulty: 'easy', days: 3 });
  assert.equal(easy.relaxed, 'difficulty');
  assert.equal(easy.routes[0].difficulty, 'medium');

  const hard = matchRoutes(routes, { region: 'chornohora', difficulty: 'hard', days: 3 });
  assert.equal(hard.routes[0].days, 3);
});

test('адреса конструктора: параметри й обраний маршрут', () => {
  const values = { ...base, days: 2, people: 3 };
  assert.equal(new URL(plannerUrl(values), 'https://example.test').searchParams.get('people'), '3');
  assert.doesNotMatch(plannerUrl(values), /route=/);
  assert.match(plannerUrl(values, 'hoverla'), /route=hoverla$/);
});

test('розклад зі збірки є для кожного маршруту', () => {
  const plans = JSON.parse(readFileSync(new URL('../data/day-plans.json', import.meta.url), 'utf8'));
  for (const route of routes) assert.equal(plans[route.id]?.length, route.days, route.id);
});
