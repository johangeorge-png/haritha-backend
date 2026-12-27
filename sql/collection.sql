USE haritha_bin;

-- One status per household per day
CREATE TABLE IF NOT EXISTS hb_collection (
  household_login_id INT NOT NULL,
  collect_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL,
  collector_login_id INT NOT NULL,
  PRIMARY KEY (household_login_id, collect_date)
);

CREATE TABLE IF NOT EXISTS hb_waste (
  id INT AUTO_INCREMENT PRIMARY KEY,
  collector_login_id INT NOT NULL,
  household_login_id INT NOT NULL,
  wet_kg DECIMAL(7,2) NOT NULL,
  dry_kg DECIMAL(7,2) NOT NULL,
  ewaste_kg DECIMAL(7,2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (collector_login_id)
);
