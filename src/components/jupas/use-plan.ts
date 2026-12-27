import { useState } from "react";
import { jupasPlanSchema, type JupasPlan } from "../../contracts/jupas";
import { useOwn } from "../account/use-own";
import { useRequest } from "../identity/use-request";

/** The student's own plan. Every change is sent whole, on top of the newest version that this page knows. */
export function useJupasPlan() {
  const { data, failure, reload, set } = useOwn("/jupas/plan", jupasPlanSchema);
  const request = useRequest();
  const [isOutdated, setIsOutdated] = useState(false);
  /** Says whether it is saved. When the plan changed on another device, the newest one is read, and the student decides again. */
  const change = async (edit: (plan: JupasPlan) => Partial<JupasPlan>): Promise<boolean> => {
    if (!data) return false;
    setIsOutdated(false);
    const result = await request.send({ method: "PUT", path: "/jupas/plan", body: { ...data, ...edit(data) }, reply: jupasPlanSchema });
    if (result?.ok) {
      set(result.data);
      return true;
    }
    if (result?.failure.code === "CONFLICT") {
      request.setFailure(null);
      setIsOutdated(true);
      await reload();
    }
    return false;
  };
  return { plan: data, failure, reload, request, isOutdated, change };
}
export type JupasPlanWork = ReturnType<typeof useJupasPlan>;
