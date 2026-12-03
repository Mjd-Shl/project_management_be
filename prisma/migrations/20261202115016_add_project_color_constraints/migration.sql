-- Project colors must use the HEX format (# followed by 6 hexadecimal characters).
-- Example: '#2563EB'.
ALTER TABLE "project"
ADD CONSTRAINT "project_color_format_check"
CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');