import mysql from 'mysql2/promise';

let pool;

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      connectionLimit: Number(process.env.DB_POOL_SIZE ?? 1),
      maxIdle: 1,
      idleTimeout: 60_000,
      connectTimeout: 5_000,
      enableKeepAlive: true,
      timezone: 'Z',
      decimalNumbers: true,
      ssl: process.env.DB_SSL === 'false' ? undefined : 'Amazon RDS',
    });
  }
  return pool;
}
