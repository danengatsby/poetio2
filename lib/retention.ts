// Shared with the Node startup job, which runs without the application bundler.
export const CONFIRM_HOURS = 24;
export const REQUEST_KEEP_HOURS = 48;
export const DELETE_OLD_REQUESTS = 'DELETE FROM order_requests WHERE created_at <= ?';
export const REDACT_EXPIRED_REQUESTS =
  "UPDATE order_requests SET payload='{}', email='', phone='' WHERE created_at <= ? AND (payload <> '{}' OR email <> '' OR phone <> '')";
