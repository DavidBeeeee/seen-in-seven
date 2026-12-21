-- WBR-499: the bundle's third book is titled Mastermind Action Document on the Book Shelf, and the
-- course description still says Mastermind Action Guide. One word changes; nothing else does.
-- Guarded: runs only while the course is unpublished and the description still reads exactly as it did
-- on 2026-12-20, so a later edit by David is never overwritten and a second run changes nothing.
-- Not applied on 2026-12-20; branch wbr-499-evening-20261220 only. Agnight applies it after review.
-- Read back: select status, description from public.solution_vault_courses where slug = 'digital-guide-bundle';

update public.solution_vault_courses
set description = 'Three digital guides: IDKWTF I am Doing, Mastermind Action Document, and Ultimate Goal Setting Workbook.',
    updated_at = now()
where slug = 'digital-guide-bundle'
  and status = 'unpublished'
  and description = 'Three digital guides: IDKWTF I am Doing, Mastermind Action Guide, and Ultimate Goal Setting Workbook.';
