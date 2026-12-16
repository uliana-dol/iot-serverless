// Lambda upload-url (бонус 7): POST /camera/upload-url
// Видає камері підписаний URL для завантаження ОДНОГО об'єкта з унікальним ключем
// безпосередньо в S3. Байти зображення не проходять ні через API Gateway, ні через Lambda, ні через чергу.

import { json, hasValidApiKey, unauthorized, parseJsonBody } from '../shared/http.js';
import { SENSOR_ID_RE } from '../shared/validation.js';
import { presignUpload, UPLOAD_URL_TTL_SEC } from '../shared/objects.js';
import { MAX_IMAGE_BYTES } from '../processor/processors/camera.js';
import { buildObjectKey, EXTENSIONS } from './key.js';

export const handler = async (event) => {
  if (!hasValidApiKey(event)) return unauthorized();

  const parsed = parseJsonBody(event);
  if (!parsed.ok) return parsed.response;
  const { sensor_id: sensorId, content_type: contentType, size_bytes: size } = parsed.data ?? {};

  const errors = [];
  if (typeof sensorId !== 'string' || !SENSOR_ID_RE.test(sensorId)) errors.push('sensor_id must be 1-64 chars [A-Za-z0-9_-]');
  if (!EXTENSIONS[contentType]) errors.push(`content_type must be one of: ${Object.keys(EXTENSIONS).join(', ')}`);
  if (!Number.isInteger(size) || size < 1 || size > MAX_IMAGE_BYTES) errors.push(`size_bytes must be an integer 1..${MAX_IMAGE_BYTES}`);
  if (errors.length) return json(400, { error: 'validation_failed', details: errors });

  const objectKey = buildObjectKey(sensorId, contentType);
  const uploadUrl = await presignUpload({ bucket: process.env.IMAGES_BUCKET, key: objectKey, contentType });

  return json(200, {
    upload_url: uploadUrl,
    object_key: objectKey,
    method: 'PUT',
    required_headers: { 'content-type': contentType },
    expires_in: UPLOAD_URL_TTL_SEC,
    max_bytes: MAX_IMAGE_BYTES,
  });
};
