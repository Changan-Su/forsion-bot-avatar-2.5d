-- Existing avatars keep an unknown origin until the author declares it.
ALTER TABLE avatars ADD COLUMN is_original INTEGER CHECK (is_original IN (0, 1));
ALTER TABLE avatars ADD COLUMN source_tag TEXT;
ALTER TABLE avatars ADD COLUMN character_tag TEXT;
