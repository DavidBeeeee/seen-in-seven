-- WBR-547: restore original OCH artwork without publishing any course.
-- Only replace the observed dead URL; leave independently changed rows alone.
update public.solution_vault_courses as c
set cover_url = art.replacement
from (values
  ('3-reasons-youve-failed', 'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2Fat9vjs0px88OivT29j1t%2Fthumbnail%2Fthumb_jsGzs0Z9m1Ouu2MNmJ4C.webp?alt=media', '/assets/covers/courses/3-reasons-youve-failed.webp'),
  ('science-based-mindset-toolkit', 'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FHqMwV8lBTvStf3cZahKw%2Fthumbnail%2Fthumb_4WGkmGB5LOHhyXOeMnUL.webp?alt=media', '/assets/covers/courses/science-based-mindset-toolkit.webp'),
  ('content-clarity-gift-pack', 'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2Fhr0yVqmsPdGWqNXTjEXH%2Fthumbnail%2FUntitled%20design%20(31).webp?alt=media', '/assets/covers/courses/content-clarity-gift-pack.webp'),
  ('digital-guide-bundle', 'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FTQ2W2pGBC9N0OybFEKUZ%2Fthumbnail%2Fthumb_prefix_02126cbc187nB8XuCnCPwOs7JgOf.webp?alt=media', '/assets/covers/courses/digital-guide-bundle.webp')
) as art(slug, legacy, replacement)
where c.slug = art.slug
  and c.status = 'unpublished'
  and c.cover_url = art.legacy;
