-- Fractional indexing relies on byte-wise ordering of position keys.
-- PostgreSQL's C collation ensures the expected order:
-- 0-9, A-Z, a-z.
ALTER TABLE "column"
ALTER COLUMN "position" TYPE TEXT COLLATE "C";

ALTER TABLE "task"
ALTER COLUMN "position" TYPE TEXT COLLATE "C";

ALTER TABLE "checklist_item"
ALTER COLUMN "position" TYPE TEXT COLLATE "C";

-- Project keys must contain 2 to 5 uppercase letters.
-- Example: 'AB' and 'ABCDE' are valid; 'ab1' is invalid.
ALTER TABLE "project"
ADD CONSTRAINT "project_key_format_check"
CHECK ("key" ~ '^[A-Z]{2,5}$');

-- Label colors must use the HEX format (# followed by 6 hexadecimal characters).
-- Example: '#2563EB'.
ALTER TABLE "label"
ADD CONSTRAINT "label_color_format_check"
CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');