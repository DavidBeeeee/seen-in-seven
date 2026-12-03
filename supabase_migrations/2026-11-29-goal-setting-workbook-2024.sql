-- WBR-500 (2026-11-29, David live): "use the 2024 one, that's the correct
-- version". Canva design DAFVEQp6UbU "Goal Setting Workbook 2024" exported as
-- PDF (11 pages), stored in solution-vault-books and read back by SHA-256.
-- The 2022 file is kept as the previous version and can be restored.
update public.solution_vault_books set
  previous_content_path = content_path,
  previous_sha256 = sha256,
  previous_file_size_bytes = file_size_bytes,
  previous_page_count = page_count,
  content_path = 'goal-setting-workbook/v2/ultimate-goal-setting-workbook-2024.pdf',
  content_version = 2, page_count = 11, file_size_bytes = 1299181,
  sha256 = '164125331b0eaeed28050098553d8a77290453a5ed7eb5f64272e827c711b723',
  subtitle = 'For 2024',
  description = 'Wrap up the year you just had, release what you don''t need, and set the goals for the one ahead.',
  cover_url = '/assets/vault/goal-setting-workbook-2024-cover.jpg',
  updated_at = now()
where slug = 'goal-setting-workbook' and content_version = 1;
