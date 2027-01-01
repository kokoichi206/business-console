UPDATE publications
SET published = strftime('%Y-%m-%dT%H:%M:%fZ', published)
WHERE length(published) > 10;
--> statement-breakpoint
-- 同じ瞬間に異なる記録がある場合は、どちらが訂正値か判断できないため主キーの衝突を無視しない。
UPDATE observations
SET at = strftime('%Y-%m-%dT%H:%M:%fZ', at);
