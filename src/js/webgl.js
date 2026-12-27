// Чи є справжня відеокарта. Програмний WebGL не беремо: 3D малювалося б ривками й гальмувало всю сторінку.
export function hasFastWebGL() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }));
  } catch {
    return false;
  }
}
