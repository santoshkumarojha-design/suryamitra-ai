-- Manual alternative to scripts/setup_database.py. Run in MySQL Workbench as an administrator.
-- Replace the placeholder password first and put the same value in backend/.env.
CREATE USER 'suryamitra_app'@'localhost' IDENTIFIED BY 'REPLACE_WITH_A_STRONG_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
  ON `gov_project`.* TO 'suryamitra_app'@'localhost';
