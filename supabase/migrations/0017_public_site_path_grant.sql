-- 0017 · company_public calls public_site_path (0016). A view reads its tables as its owner but checks the
-- functions it calls as the reader, so anon (the sign-in page) and signed-in people need EXECUTE on it.
-- Safe to grant: it only ever returns the path of a ready file in the public-site bucket, which is public anyway.
grant execute on function public.public_site_path(uuid) to anon, authenticated;
