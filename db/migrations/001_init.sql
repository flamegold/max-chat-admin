CREATE TABLE IF NOT EXISTS `tracked_chats` (
  `chat_id` VARCHAR(64) NOT NULL,
  `label` VARCHAR(255) NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`chat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chat_snapshots` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `chat_id` VARCHAR(64) NOT NULL,
  `taken_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `chat_json` JSON NOT NULL,
  `members_count` INT NULL,
  `members_json` JSON NULL,
  PRIMARY KEY (`id`),
  KEY `idx_chat_snapshots_chat_id_taken_at` (`chat_id`, `taken_at`, `id`),
  CONSTRAINT `fk_chat_snapshots_chat_id` FOREIGN KEY (`chat_id`) REFERENCES `tracked_chats` (`chat_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
