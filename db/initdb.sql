CREATE TABLE items (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(200) NOT NULL CHECK (btrim(name) <> ''),
  description VARCHAR(2000) NOT NULL DEFAULT '',
  photo_file  TEXT
);
