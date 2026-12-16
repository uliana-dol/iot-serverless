import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { json, hasValidApiKey, unauthorized, parseJsonBody } from '../shared/http.js';
import { validateMeasurement } from '../shared/validation.js';
import { log } from '../shared/log.js';

const sqs = new SQSClient({});

export const handler = async (event) => {
  if (!hasValidApiKey(event)) return unauthorized();

  const parsed = parseJsonBody(event);
  if (!parsed.ok) return parsed.response;

  const errors = validateMeasurement(parsed.data);
  if (errors.length) {
    return json(400, { error: 'validation_failed', details: errors });
  }

  try {
    const res = await sqs.send(new SendMessageCommand({
      QueueUrl: process.env.QUEUE_URL,
      MessageBody: parsed.raw,
      MessageAttributes: {
        sensor_type: { DataType: 'String', StringValue: parsed.data.sensor_type },
      },
    }));
    return json(202, { message_id: res.MessageId, status: 'queued' });
  } catch (err) {
    log('error', 'sqs_send_failed', { error: err.message, sensor_id: parsed.data.sensor_id });
    return json(503, { error: 'queue_unavailable', message: 'Try again later' });
  }
};
