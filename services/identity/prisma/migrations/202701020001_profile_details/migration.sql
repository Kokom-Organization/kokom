ALTER TABLE users ADD COLUMN avatar_url text, ADD COLUMN bio varchar(280) NOT NULL DEFAULT '';
ALTER TABLE users ADD CONSTRAINT user_avatar_size CHECK (avatar_url IS NULL OR length(avatar_url) <= 32000);
