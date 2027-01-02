USE haritha_bin;

CREATE TABLE IF NOT EXISTS hb_password_reset (
  login_id INT PRIMARY KEY,
  code_hash VARCHAR(100) NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  sent_at DATETIME NOT NULL,
  window_start DATETIME NOT NULL,
  sent_count INT NOT NULL DEFAULT 1
);