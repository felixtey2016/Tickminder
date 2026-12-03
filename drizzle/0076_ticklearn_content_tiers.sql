ALTER TABLE accounts ADD COLUMN ticklearn_tier TEXT NOT NULL DEFAULT 'free' CHECK (ticklearn_tier IN ('free','premium'));
ALTER TABLE quizzes ADD COLUMN ticklearn_free INTEGER NOT NULL DEFAULT 0 CHECK (ticklearn_free IN (0,1));
UPDATE quizzes SET ticklearn_free=1 WHERE visibility='public' AND deleted_at IS NULL AND shared_revision IS NOT NULL;
ALTER TABLE watch_preview_videos ADD COLUMN ticklearn_free INTEGER NOT NULL DEFAULT 0 CHECK (ticklearn_free IN (0,1));
UPDATE watch_preview_videos SET ticklearn_free=1;
CREATE TABLE ticklearn_game_access (
  game_id TEXT NOT NULL,
  version TEXT NOT NULL,
  free INTEGER NOT NULL CHECK (free IN (0,1)),
  PRIMARY KEY (game_id,version)
);
