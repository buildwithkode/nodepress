/**
 * Statuses that change what the public sees: setting one needs the publish
 * permission (draft and pending_review only need create / update).
 */
export const LIVE_STATUSES = ['published', 'staging', 'archived'] as const;

export const needsPublish = (status: unknown): boolean => (LIVE_STATUSES as readonly unknown[]).includes(status);

/** What POST /entries stores when no status is sent — so it's what the permission check must see. */
export const DEFAULT_CREATE_STATUS = 'published';
