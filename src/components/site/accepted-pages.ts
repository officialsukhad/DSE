/** People accept these two when they register, and again whenever a new version is published. */
export const isAcceptedByAll = (key: string) => key === "terms" || key === "privacy";
