import "server-only";

/** The limit that docs/contracts/s03-publishing.md sets for the text of a course or a content item. */
export const draftBytes = 256 * 1024;
/** The one it sets for a new order, enough for two full lists of identifiers. */
export const orderBytes = 64 * 1024;
