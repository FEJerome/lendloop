-- Function privileges. Functions are created with EXECUTE granted to PUBLIC
-- by default; this migration revokes that and applies the minimum grants.
-- See docs/supabase-database.md for the full grant matrix.

-- Internal helpers: no direct execute for any API role. They only run inside
-- security-definer functions owned by postgres.
revoke all on function public.loan_ranges_conflict(date, date, date, date) from public, anon, authenticated, service_role;
revoke all on function public.loan_notification_message(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.build_loan_notification(uuid) from public, anon, authenticated, service_role;
revoke all on function public.restore_availability_if_free(uuid) from public, anon, authenticated, service_role;
revoke all on function public.loan_view_json(public.loans, uuid) from public, anon, authenticated, service_role;

-- Loan state machine: signed-in users only. Each function re-validates the
-- caller via auth.uid() and the current row state.
revoke all on function public.request_loan(uuid, date, date) from public, anon, service_role;
grant execute on function public.request_loan(uuid, date, date) to authenticated;

revoke all on function public.approve_loan(uuid) from public, anon, service_role;
grant execute on function public.approve_loan(uuid) to authenticated;

revoke all on function public.reject_loan(uuid) from public, anon, service_role;
grant execute on function public.reject_loan(uuid) to authenticated;

revoke all on function public.cancel_loan(uuid) from public, anon, service_role;
grant execute on function public.cancel_loan(uuid) to authenticated;

revoke all on function public.request_return(uuid) from public, anon, service_role;
grant execute on function public.request_return(uuid) to authenticated;

revoke all on function public.mark_returned(uuid) from public, anon, service_role;
grant execute on function public.mark_returned(uuid) to authenticated;

revoke all on function public.confirm_returned(uuid) from public, anon, service_role;
grant execute on function public.confirm_returned(uuid) to authenticated;

-- Profile: anonymous-safe (returns null without a session), mirrors
-- convex users.current.
revoke all on function public.get_my_profile() from public, service_role;
grant execute on function public.get_my_profile() to anon, authenticated;

-- Catalog: signed-in users only.
revoke all on function public.create_listing(text, text, text, text) from public, anon, service_role;
grant execute on function public.create_listing(text, text, text, text) to authenticated;

revoke all on function public.list_my_listings() from public, anon, service_role;
grant execute on function public.list_my_listings() to authenticated;

revoke all on function public.list_my_borrowing() from public, anon, service_role;
grant execute on function public.list_my_borrowing() to authenticated;

revoke all on function public.list_incoming_requests() from public, anon, service_role;
grant execute on function public.list_incoming_requests() to authenticated;

-- Admin RPCs: executable by any signed-in user, but every function raises
-- 'Admin access required' unless public.is_admin() holds. The privilege
-- boundary is enforced inside the function, never by the UI.
revoke all on function public.admin_list_loans() from public, anon, service_role;
grant execute on function public.admin_list_loans() to authenticated;

revoke all on function public.admin_list_listings() from public, anon, service_role;
grant execute on function public.admin_list_listings() to authenticated;

revoke all on function public.admin_list_users() from public, anon, service_role;
grant execute on function public.admin_list_users() to authenticated;

revoke all on function public.admin_soft_delete_listing(uuid) from public, anon, service_role;
grant execute on function public.admin_soft_delete_listing(uuid) to authenticated;

revoke all on function public.admin_set_trusted_lender(uuid, boolean) from public, anon, service_role;
grant execute on function public.admin_set_trusted_lender(uuid, boolean) to authenticated;

revoke all on function public.admin_get_settings() from public, anon, service_role;
grant execute on function public.admin_get_settings() to authenticated;

revoke all on function public.admin_set_overdue_reminder_mode(text) from public, anon, service_role;
grant execute on function public.admin_set_overdue_reminder_mode(text) to authenticated;

-- Automation RPCs: service_role only. The service key is server-side only
-- (Next.js automation endpoints / n8n after HMAC verification).
revoke all on function public.overdue_digest() from public, anon, authenticated;
grant execute on function public.overdue_digest() to service_role;

revoke all on function public.record_overdue_reminder_receipt(uuid, date, text) from public, anon, authenticated;
grant execute on function public.record_overdue_reminder_receipt(uuid, date, text) to service_role;

revoke all on function public.notification_receipt_exists(uuid) from public, anon, authenticated;
grant execute on function public.notification_receipt_exists(uuid) to service_role;

revoke all on function public.record_notification_receipt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_notification_receipt(uuid, uuid, text) to service_role;

revoke all on function public.pending_notification_events(integer, interval) from public, anon, authenticated;
grant execute on function public.pending_notification_events(integer, interval) to service_role;

revoke all on function public.get_notification_event(uuid) from public, anon, authenticated;
grant execute on function public.get_notification_event(uuid) to service_role;
