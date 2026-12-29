// Усі 3D-підйоми сайту: маршрути з data.json і місця з 3D-карти регіонів (places.json), до яких немає окремого маршруту.
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const capital = (name) => name[0].toUpperCase() + name.slice(1);

export const { routes } = read('data.json');
/** Місця у вигляді маршруту: id — «place-<назва>», мета — саме місце, назад тією ж стежкою. Висоту озера чи водоспаду беремо з рельєфу. */
export const places = read('places.json').filter((place) => !place.route).map((place) => ({
  ...place, id: `place-${place.id}`, photo: place.id, name: capital(place.name), peakM: place.altitude,
  coords: { start: place.from, peak: place.at, peakName: capital(place.name) },
}));
export const climbs = [...routes, ...places];
