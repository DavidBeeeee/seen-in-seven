-- WBR-500 WBR-501 (2026-11-29, David live): shelf and Classroom cleanup.
-- "Take out" = status 'retired': hidden from members and from the admin
-- preview, rows and every grant kept, restorable by setting the status back.
-- Covers: the 3D book covers David uses on coloradomastermind.com/#tools
-- (EZ 8 Steps, Credit Score) and the Content Toolkit book from the Content
-- Clarity Gift Pack art.

update public.solution_vault_courses set status = 'retired', updated_at = now()
where slug in ('ez-8-steps', 'idkwtf-media-kit', 'vip-vault', '7-videos-in-7-days',
               'exit-escalator-engine', 'one-month-unlimited-teamwork');

update public.solution_vault_books set status = 'retired', updated_at = now()
where slug in ('evening-reflection-guide', 'what-to-post', 'content-strategy-worksheet',
               'sample-web-book', 'filming-video-shorts-guide', 'hooks-and-cta-scripts');

update public.solution_vault_books set cover_url = '/assets/vault/ez-8-steps-cover-3d.png', updated_at = now() where slug = 'ez-8-steps';
update public.solution_vault_books set cover_url = '/assets/vault/six-fix-cover-3d.png', updated_at = now() where slug = 'six-fix';
update public.solution_vault_books set cover_url = '/assets/vault/content-toolkit-cover-3d.jpg', updated_at = now() where slug = 'content-toolkit';
