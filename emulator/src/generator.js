const REVERSION = 0.05; 

export function gauss(random = Math.random) {
  let u1 = random();
  const u2 = random();
  if (u1 < Number.EPSILON) u1 = Number.EPSILON;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clamp(x, min, max) {
  return Math.min(max, Math.max(min, x));
}

/**
 * @returns {{ next: number, reported: number, anomaly: boolean }}
 *   next     — значення, від якого рахуємо наступний крок (без аномалії);
 *   reported — значення, яке надсилаємо (при аномалії це стрибок);
 */
export function nextValue(prev, sensor, anomalyRate = 0, random = Math.random) {
  const drift = REVERSION * (sensor.base - prev);
  const next = clamp(prev + drift + sensor.noise * gauss(random), sensor.min, sensor.max);

  if (random() < anomalyRate) {
    const direction = random() < 0.5 ? -1 : 1;
    const spike = clamp(next + direction * 20 * sensor.noise, sensor.min, sensor.max);
    return { next, reported: spike, anomaly: true };
  }
  return { next, reported: next, anomaly: false };
}
