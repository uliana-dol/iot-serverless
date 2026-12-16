export const SCHEMA_VERSION = 1;

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS measurements (
     id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
     sensor_id       VARCHAR(64)     NOT NULL,
     sensor_type     ENUM('temperature','humidity','light','camera') NOT NULL,
     value           DOUBLE          NOT NULL COMMENT 'значення як надіслав датчик',
     unit            VARCHAR(8)      NOT NULL COMMENT 'одиниця, як надіслав датчик',
     value_si        DOUBLE          NULL     COMMENT 'перераховане в одиниці SI',
     unit_si         VARCHAR(8)      NULL,
     delta           DOUBLE          NULL     COMMENT 'відхилення від попереднього вимірювання',
     status          ENUM('ok','anomaly') NOT NULL DEFAULT 'ok',
     anomaly_reason  VARCHAR(64)     NULL,
     category        VARCHAR(32)     NULL     COMMENT 'рівень комфорту / освітленості',
     object_key      VARCHAR(512)    NULL     COMMENT 'ключ об''єкта S3 для камери',
     lat             DECIMAL(9,6)    NOT NULL,
     lon             DECIMAL(9,6)    NOT NULL,
     measured_at     DATETIME(3)     NOT NULL COMMENT 'UTC, час вимірювання на датчику',
     processed_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
     message_id      VARCHAR(100)    NULL     COMMENT 'SQS MessageId першої успішної обробки',
     PRIMARY KEY (id),
     UNIQUE KEY uq_sensor_time (sensor_id, measured_at),
     KEY ix_type_time (sensor_type, measured_at),
     KEY ix_anomalies (status, measured_at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS schema_migrations (
     version     INT         NOT NULL PRIMARY KEY,
     applied_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
   ) ENGINE=InnoDB`,

  `INSERT IGNORE INTO schema_migrations (version) VALUES (${SCHEMA_VERSION})`,
];
