-- Pending migration: apply through the database migration tool when reachable.
-- Discover the actual date constraint rather than assuming its generated name.
DO $$
DECLARE
  date_constraint text;
BEGIN
  SELECT conname INTO STRICT date_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.bookings'::regclass
    AND contype = 'c'
    AND regexp_replace(pg_get_constraintdef(oid), '\s+', '', 'g') = 'CHECK((check_out>check_in))';

  EXECUTE format('ALTER TABLE public.bookings DROP CONSTRAINT %I', date_constraint);
  EXECUTE format('ALTER TABLE public.bookings ADD CONSTRAINT %I CHECK (check_out >= check_in)', date_constraint);
END $$;

-- Keep day-use reservations visible for the whole booked date.
-- Preserve the existing return type and access permissions.
CREATE OR REPLACE FUNCTION public.get_reserved_ranges()
RETURNS TABLE(check_in timestamptz, check_out timestamptz)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT check_in, check_out FROM public.bookings
  WHERE status IN ('new','contacted','confirmed') AND check_out >= current_date;
$function$;