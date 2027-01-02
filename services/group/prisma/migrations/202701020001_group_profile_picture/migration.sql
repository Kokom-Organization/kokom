ALTER TABLE groups ADD COLUMN avatar_url text;
ALTER TABLE groups ADD CONSTRAINT group_avatar_size CHECK (avatar_url IS NULL OR length(avatar_url) <= 32000);
