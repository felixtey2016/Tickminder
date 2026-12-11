ALTER TABLE kronik_campaigns ADD COLUMN draw_reset_days INTEGER NOT NULL DEFAULT 7
  CHECK(draw_reset_days BETWEEN 1 AND 30);

CREATE INDEX IF NOT EXISTS kronik_draw_account_time
  ON kronik_draws(game_id,account_id,created_at);
CREATE INDEX IF NOT EXISTS tickcard_pack_account_time
  ON tickcard_pack_opens(game_id,account_id,opened_at) WHERE week_start IS NOT NULL;
