ALTER TABLE kronik_campaigns ADD COLUMN premium_player_weekly_limit INTEGER
  CHECK(premium_player_weekly_limit BETWEEN 1 AND 100);
ALTER TABLE kronik_campaigns ADD COLUMN premium_weights_json TEXT
  CHECK(json_valid(premium_weights_json));
