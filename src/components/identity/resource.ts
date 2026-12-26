import { useEffect } from "react";
import type { z } from "zod";
import { availabilityResponseSchema } from "../../contracts/auth";
import { currentViewerResponseSchema, type Viewer } from "../../contracts/viewer";
import { callApi, type Failure } from "./api-client";
import { createStore, useStore } from "./store";

type Loaded<T> = { data: T | null; failure: Failure | null };

/** Something read from the server once and shared by everything that shows it. */
export function createResource<T>(path: `/${string}`, reply: z.ZodType<T>) {
  const store = createStore<Loaded<T>>({ data: null, failure: null });
  let latest = 0;
  let isLoading = false;

  /** Reads it again. What is already shown stays if this fails. */
  async function load(): Promise<void> {
    const mine = ++latest;
    isLoading = true;
    if (store.get().failure) store.reset();
    const result = await callApi({ method: "GET", path, reply });
    if (mine !== latest) return;
    isLoading = false;
    if (result.ok) store.set({ data: result.data, failure: null });
    else if (store.get().data === null) store.set({ data: null, failure: result.failure });
  }

  return {
    store,
    load,
    loadOnce() {
      if (!isLoading && store.get().data === null) void load();
    },
    /** Takes a newer value from another reply. A slower read cannot replace it. */
    set(data: T) {
      latest++;
      isLoading = false;
      store.set({ data, failure: null });
    },
  };
}

export const viewerResource = createResource("/viewer", currentViewerResponseSchema);
export const availabilityResource = createResource("/auth/availability", availabilityResponseSchema);

export const setViewer = (viewer: Viewer | null) => viewerResource.set({ viewer });

export type Resource<T> = ReturnType<typeof createResource<T>>;

export function useResource<T>(resource: Resource<T>): Loaded<T> {
  useEffect(() => resource.loadOnce(), [resource]);
  return useStore(resource.store);
}
