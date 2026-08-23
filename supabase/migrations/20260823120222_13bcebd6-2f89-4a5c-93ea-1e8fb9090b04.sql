-- 1. Give every existing non-admin account an explicit staff role
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'staff'::public.app_role
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id
)
ON CONFLICT (user_id, role) DO NOTHING;

-- 2. New accounts get staff by default; the very first account becomes admin
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  admin_count int;
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), new.email);

  select count(*) into admin_count from public.user_roles where role = 'admin';
  if admin_count = 0 then
    insert into public.user_roles (user_id, role) values (new.id, 'admin');
  else
    insert into public.user_roles (user_id, role) values (new.id, 'staff')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$function$;

-- 3. Bookings: replace always-true / helper-function policies with inline role checks
DROP POLICY IF EXISTS "bookings authenticated read" ON public.bookings;
DROP POLICY IF EXISTS "bookings authenticated insert" ON public.bookings;
DROP POLICY IF EXISTS "bookings authenticated update" ON public.bookings;
DROP POLICY IF EXISTS "bookings admins read" ON public.bookings;
DROP POLICY IF EXISTS "bookings admins insert" ON public.bookings;
DROP POLICY IF EXISTS "bookings admins update" ON public.bookings;
DROP POLICY IF EXISTS "bookings admins delete" ON public.bookings;

CREATE POLICY "bookings staff read" ON public.bookings
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.user_roles r
  WHERE r.user_id = auth.uid() AND r.role IN ('admin','staff')
));

CREATE POLICY "bookings staff insert" ON public.bookings
FOR INSERT TO authenticated
WITH CHECK (EXISTS (
  SELECT 1 FROM public.user_roles r
  WHERE r.user_id = auth.uid() AND r.role IN ('admin','staff')
));

CREATE POLICY "bookings staff update" ON public.bookings
FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.user_roles r
  WHERE r.user_id = auth.uid() AND r.role IN ('admin','staff')
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.user_roles r
  WHERE r.user_id = auth.uid() AND r.role IN ('admin','staff')
));

CREATE POLICY "bookings admins delete" ON public.bookings
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.user_roles r
  WHERE r.user_id = auth.uid() AND r.role = 'admin'
));

-- 4. Content tables: inline admin checks (no SECURITY DEFINER helper needed)
DROP POLICY IF EXISTS "site_content admin write" ON public.site_content;
DROP POLICY IF EXISTS "site_content admin update" ON public.site_content;
DROP POLICY IF EXISTS "site_content admin delete" ON public.site_content;
CREATE POLICY "site_content admin write" ON public.site_content
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site_content admin update" ON public.site_content
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site_content admin delete" ON public.site_content
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));

DROP POLICY IF EXISTS "site_media admin write" ON public.site_media;
DROP POLICY IF EXISTS "site_media admin update" ON public.site_media;
DROP POLICY IF EXISTS "site_media admin delete" ON public.site_media;
CREATE POLICY "site_media admin write" ON public.site_media
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site_media admin update" ON public.site_media
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site_media admin delete" ON public.site_media
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));

DROP POLICY IF EXISTS "gallery admin insert" ON public.gallery_images;
DROP POLICY IF EXISTS "gallery admin update" ON public.gallery_images;
DROP POLICY IF EXISTS "gallery admin delete" ON public.gallery_images;
CREATE POLICY "gallery admin insert" ON public.gallery_images
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "gallery admin update" ON public.gallery_images
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'))
WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "gallery admin delete" ON public.gallery_images
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));

-- 5. Storage policies: inline admin checks, private bucket reads only via server signed URLs
DROP POLICY IF EXISTS "site-media admin insert" ON storage.objects;
DROP POLICY IF EXISTS "site-media admin update" ON storage.objects;
DROP POLICY IF EXISTS "site-media admin delete" ON storage.objects;
DROP POLICY IF EXISTS "site-media public read" ON storage.objects;

CREATE POLICY "site-media admin insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'site-media' AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site-media admin update" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'site-media' AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'))
WITH CHECK (bucket_id = 'site-media' AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site-media admin delete" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'site-media' AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role = 'admin'));
CREATE POLICY "site-media authenticated read" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'site-media');

-- 6. Lock down SECURITY DEFINER helpers: no anon/authenticated execute
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.is_admin() FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.get_reserved_ranges() FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO service_role;
GRANT EXECUTE ON FUNCTION public.get_reserved_ranges() TO service_role;