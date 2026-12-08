/**
 * Vercel Functions' default request body limit, in bytes. A larger request gets a 413 from the platform
 * before the app runs, so anything posted through a route action has to fit under it.
 */
export const VERCEL_REQUEST_BODY_LIMIT = 4_500_000;

/** Logos are posted through the settings action, so a logo plus the form around it stays under that limit. */
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;
export const LOGO_MAX_LABEL = "4 MB";
