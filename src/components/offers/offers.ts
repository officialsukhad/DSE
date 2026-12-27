import { useEffect } from "react";
import { offerOptionsSchema } from "../../contracts/finance";
import { atSignOut } from "../identity/drafts";
import { createResource } from "../identity/resource";
import { useStore } from "../identity/store";

/** Whether subscriptions and referrals are on. While one is off, no page and no menu mentions it. */
const offersResource = createResource("/offer-options", offerOptionsSchema);
atSignOut(offersResource.store.reset);

/** Both are off until it is known, and when it cannot be read. */
export function useOffers(isNeeded = true) {
  useEffect(() => {
    if (isNeeded) offersResource.loadOnce();
  }, [isNeeded]);
  const { data, failure } = useStore(offersResource.store);
  return { subscriptions: data?.subscriptions ?? false, referrals: data?.referrals ?? false, isKnown: data !== null, failure, reload: offersResource.load };
}
