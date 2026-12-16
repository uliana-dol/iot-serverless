import { PoisonMessageError } from '../../shared/errors.js';

export const OPERATING_RANGE_C = { min: -40, max: 85 };
export const SPIKE_C = 5;

export function toCelsius(value, unit) {
  if (unit === 'C') return value;
  if (unit === 'F') return (value - 32) * 5 / 9;
  if (unit === 'K') return value - 273.15;
  throw new PoisonMessageError(`unsupported temperature unit: ${unit}`);
}

const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

export function processTemperature(m, previous) {
  const celsius = toCelsius(m.value, m.unit);
  if (celsius < -273.15) {
    throw new PoisonMessageError(`temperature ${m.value} ${m.unit} is below absolute zero`);
  }

  const kelvin = celsius + 273.15;
  const delta = previous?.value_si != null ? round(kelvin - previous.value_si) : null;

  let anomalyReason = null;
  if (celsius < OPERATING_RANGE_C.min || celsius > OPERATING_RANGE_C.max) anomalyReason = 'out_of_range';
  else if (delta !== null && Math.abs(delta) > SPIKE_C) anomalyReason = 'spike';

  const category = celsius < 18 ? 'cold' : celsius <= 26 ? 'comfortable' : 'hot';

  return {
    value_si: round(kelvin),
    unit_si: 'K',
    delta,
    status: anomalyReason ? 'anomaly' : 'ok',
    anomaly_reason: anomalyReason,
    category,
  };
}
