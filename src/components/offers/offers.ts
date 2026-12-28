import { useEffect } from "react";
import { offerOptionsSchema } from "../../contracts/finance";
import { atSignOut } from "../identity/drafts";
import { createResource } from "../identity/resource";
import { useStore } from "../identity/store";

/** Which offers are on. While one is off, no page and no menu mentions it. */
const offersResource = createResource("/offer-options", offerOptionsSchema);
atSignOut(offersResource.store.reset);

/** All are off until it is known, and when it cannot be read. */
export function useOffers(isNeeded = true) {
  useEffect(() => {
    if (isNeeded) offersResource.loadOnce();
  }, [isNeeded]);
  const { data, failure } = useStore(offersResource.store);
  return {
    subscriptions: data?.subscriptions ?? false,
    referrals: data?.referrals ?? false,
    gifts: data?.gifts ?? false,
    groups: data?.groups ?? false,
    schoolLicences: data?.schoolLicences ?? false,
    isKnown: data !== null,
    failure,
    reload: offersResource.load,
  };
}
