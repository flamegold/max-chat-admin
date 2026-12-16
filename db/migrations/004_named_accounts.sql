ALTER TABLE users ADD COLUMN requires_max TINYINT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN disabled_at DATETIME(3) NULL,
    ADD COLUMN setup_hash CHAR(64) CHARACTER SET ascii NULL,
    ADD COLUMN setup_until BIGINT UNSIGNED NULL,
    ADD UNIQUE KEY uniq_botinfo_setup_hash (setup_hash);
