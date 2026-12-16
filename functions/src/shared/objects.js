import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3 = new S3Client({});

export const UPLOAD_URL_TTL_SEC = Number(process.env.UPLOAD_URL_TTL_SEC ?? 300);
export const READ_URL_TTL_SEC = Number(process.env.READ_URL_TTL_SEC ?? 900);

export function presignUpload({ bucket, key, contentType }) {
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType });
  return getSignedUrl(s3, command, { expiresIn: UPLOAD_URL_TTL_SEC });
}

export function presignRead({ bucket, key }) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: READ_URL_TTL_SEC });
}

/** @returns {Promise<{size: number, contentType: string} | null>} null, якщо об'єкта немає */
export async function headObject({ bucket, key }) {
  try {
    const res = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { size: res.ContentLength, contentType: res.ContentType ?? '' };
  } catch (err) {
    if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}
