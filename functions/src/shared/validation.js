export const SENSOR_TYPES = ['temperature', 'humidity', 'light', 'camera'];

export const ALLOWED_UNITS = {
  temperature: ['C', 'F', 'K'],
  humidity: ['%'],
  light: ['lux'],
  camera: ['B'],
};

export const SENSOR_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000; 

export function isIsoUtc(s) {
  return typeof s === 'string' && ISO_UTC_RE.test(s) && !Number.isNaN(Date.parse(s));
}

/**
 * @returns {string[]} перелік помилок; порожній масив означає, що повідомлення валідне
 */
export function validateMeasurement(m, { now = Date.now(), checkFuture = true } = {}) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) {
    return ['body must be a JSON object'];
  }
  const errors = [];

  if (typeof m.sensor_id !== 'string' || !SENSOR_ID_RE.test(m.sensor_id)) {
    errors.push('sensor_id must be a string of 1-64 chars [A-Za-z0-9_-]');
  }

  const typeOk = SENSOR_TYPES.includes(m.sensor_type);
  if (!typeOk) errors.push(`sensor_type must be one of: ${SENSOR_TYPES.join(', ')}`);

  if (typeof m.value !== 'number' || !Number.isFinite(m.value)) {
    errors.push('value must be a finite number');
  }

  if (typeof m.unit !== 'string' || m.unit.length === 0) {
    errors.push('unit must be a non-empty string');
  } else if (typeOk && !ALLOWED_UNITS[m.sensor_type].includes(m.unit)) {
    errors.push(`unit for ${m.sensor_type} must be one of: ${ALLOWED_UNITS[m.sensor_type].join(', ')}`);
  }

  const loc = m.location;
  if (loc === null || typeof loc !== 'object' || Array.isArray(loc)) {
    errors.push('location must be an object {lat, lon}');
  } else {
    if (typeof loc.lat !== 'number' || !(loc.lat >= -90 && loc.lat <= 90)) {
      errors.push('location.lat must be a number in [-90, 90]');
    }
    if (typeof loc.lon !== 'number' || !(loc.lon >= -180 && loc.lon <= 180)) {
      errors.push('location.lon must be a number in [-180, 180]');
    }
  }

  if (!isIsoUtc(m.measured_at)) {
    errors.push('measured_at must be ISO 8601 UTC, e.g. 2026-12-16T10:00:00.123Z');
  } else if (checkFuture && Date.parse(m.measured_at) - now > MAX_FUTURE_SKEW_MS) {
    errors.push('measured_at is more than 5 minutes in the future');
  }

  if (m.sensor_type === 'camera') {
    if (typeof m.object_key !== 'string' || typeof m.sensor_id !== 'string' ||
        !m.object_key.startsWith(`camera/${m.sensor_id}/`) || m.object_key.length > 512) {
      errors.push('object_key is required for camera and must start with camera/<sensor_id>/');
    }
    if (Number.isFinite(m.value) && !(Number.isInteger(m.value) && m.value > 0)) {
      errors.push('value for camera must be a positive integer (image size in bytes)');
    }
  }

  return errors;
}
