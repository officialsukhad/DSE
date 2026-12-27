"use client";

import { Avatar } from "./avatar";
import { useResource } from "../identity/resource";
import { preferencesResource, useDisplay } from "./preferences";

/** The small drawing beside the person's name. Where it stands, the display that they chose is applied. */
export function OwnLook() {
  useDisplay();
  const { data } = useResource(preferencesResource);
  return data && <Avatar avatar={data.avatar} />;
}
