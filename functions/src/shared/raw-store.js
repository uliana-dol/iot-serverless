import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const RAW_TTL_DAYS = Number(process.env.RAW_TTL_DAYS ?? 30);

export function createRawStore(tableName) {
  return {
    async put(item) {
      try {
        await doc.send(new PutCommand({
          TableName: tableName,
          Item: {
            ...item,
            ingested_at: new Date().toISOString(),
            expires_at: Math.floor(Date.now() / 1000) + RAW_TTL_DAYS * 86400,
          },
          ConditionExpression: 'attribute_not_exists(sensor_id)',
        }));
        return { inserted: true };
      } catch (err) {
        if (err.name === 'ConditionalCheckFailedException') return { inserted: false };
        throw err;
      }
    },

    async history({ sensorId, from, to, limit }) {
      const items = [];
      let startKey;
      do {
        const res = await doc.send(new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'sensor_id = :s AND measured_at BETWEEN :from AND :to',
          ExpressionAttributeValues: { ':s': sensorId, ':from': from.toISOString(), ':to': to.toISOString() },
          ScanIndexForward: false,
          Limit: limit - items.length,
          ExclusiveStartKey: startKey,
        }));
        items.push(...res.Items);
        startKey = res.LastEvaluatedKey;
      } while (startKey && items.length < limit);
      return items;
    },
  };
}
