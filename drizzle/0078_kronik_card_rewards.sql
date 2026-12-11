CREATE TABLE IF NOT EXISTS kronik_campaigns (
  game_id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES tuition_groups(id),
  quiz_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(quiz_ids_json)),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  min_score_percent INTEGER NOT NULL DEFAULT 0 CHECK(min_score_percent BETWEEN 0 AND 100),
  player_weekly_limit INTEGER NOT NULL DEFAULT 3 CHECK(player_weekly_limit BETWEEN 1 AND 100),
  reward_weekly_limit INTEGER NOT NULL DEFAULT 0 CHECK(reward_weekly_limit BETWEEN 0 AND 100),
  weights_json TEXT NOT NULL DEFAULT '[5300,2500,1500,500,150,50]' CHECK(json_valid(weights_json)),
  opens_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES accounts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS kronik_tickets (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES kronik_campaigns(game_id),
  account_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0 CHECK(used IN (0,1)),
  UNIQUE(game_id,account_id,quiz_id)
);
CREATE INDEX IF NOT EXISTS kronik_available_ticket ON kronik_tickets(game_id,account_id,issued_at,id) WHERE used=0;

CREATE TABLE IF NOT EXISTS kronik_draws (
  game_id TEXT NOT NULL REFERENCES kronik_campaigns(game_id),
  account_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL UNIQUE REFERENCES kronik_tickets(id),
  week_start TEXT NOT NULL,
  card_id TEXT NOT NULL,
  card_name TEXT NOT NULL,
  rarity TEXT NOT NULL CHECK(rarity IN ('C','R','SR','SSR','UR','SP')),
  rewarded INTEGER NOT NULL CHECK(rewarded IN (0,1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY(game_id,account_id,request_id)
);
CREATE INDEX IF NOT EXISTS kronik_draw_week ON kronik_draws(game_id,account_id,week_start);
CREATE INDEX IF NOT EXISTS kronik_draw_history ON kronik_draws(game_id,account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS kronik_reward_week ON kronik_draws(game_id,week_start) WHERE rewarded=1;

CREATE TRIGGER IF NOT EXISTS kronik_consume_ticket AFTER INSERT ON kronik_draws
BEGIN
  UPDATE kronik_tickets SET used=1 WHERE id=NEW.ticket_id;
END;
