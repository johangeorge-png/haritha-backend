USE haritha_bin;

-- One ward for each collector
CREATE TABLE IF NOT EXISTS hb_collector_ward (
  collector_login_id INT PRIMARY KEY,
  ward_no VARCHAR(20) NOT NULL
);
