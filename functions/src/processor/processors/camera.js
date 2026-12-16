import { TransientError } from '../../shared/errors.js';

export const MAX_IMAGE_BYTES = 1024 * 1024;

export function processCamera(m, _previous, objectInfo) {
  if (!objectInfo) {
    throw new TransientError(`object ${m.object_key} not found in bucket`);
  }

  let anomalyReason = null;
  if (objectInfo.size > MAX_IMAGE_BYTES) anomalyReason = 'image_too_large';
  else if (!objectInfo.contentType.startsWith('image/')) anomalyReason = 'not_an_image';
  else if (objectInfo.size !== m.value) anomalyReason = 'size_mismatch';

  return {
    value_si: objectInfo.size,
    unit_si: 'B',
    delta: null,
    status: anomalyReason ? 'anomaly' : 'ok',
    anomaly_reason: anomalyReason,
    category: 'image',
  };
}
