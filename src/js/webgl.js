// Чи є справжня відеокарта. Програмний WebGL не беремо: 3D малювалося б ривками й гальмувало всю сторінку.
// Перевірка сама створює WebGL і триває десятки мілісекунд, тому робимо її раз на сторінку й одразу звільняємо відеокарту.
let fast;
export function hasFastWebGL() {
  if (fast !== undefined) return fast;
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    fast = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    fast = false;
  }
  return fast;
}
