USE haritha_bin;

CREATE TABLE IF NOT EXISTS hb_issue (
  id INT AUTO_INCREMENT PRIMARY KEY,
  collector_login_id INT NOT NULL,
  subject VARCHAR(100) NOT NULL,
  household VARCHAR(100) NOT NULL DEFAULT 'General',
  description VARCHAR(1000) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Open',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (collector_login_id)
);
