-- CIV-5465 (CIV-5454 logging review, gap 8): each call's answer size in characters (before the log cuts it), 1 where it
-- was the first request its Worker instance served (a cold start, so its ms includes start-up), and the Cloudflare data
-- centre (colo) that answered. Empty on calls logged before it.
ALTER TABLE calls ADD COLUMN result_chars INTEGER;
ALTER TABLE calls ADD COLUMN cold INTEGER;
ALTER TABLE calls ADD COLUMN colo TEXT;
