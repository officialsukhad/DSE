import { expect, it } from "vitest";
import { watchRelease, type WayBack } from "../../scripts/release/watch";

const back: WayBack = { outcome: "goBack", deploymentId: "made-up-1", sha: "a".repeat(40) };

/** A site that answers with these looks, one after the other, and with the last one from then on. */
function site(looks: string, { way = back, broken = false }: { way?: WayBack; broken?: boolean } = {}) {
  const seen = { looks: 0, claimed: 0, wentBackTo: [] as string[], told: [] as string[], waited: 0 };
  return {
    seen,
    watched: {
      isWell: () => {
        const look = looks[Math.min(seen.looks, looks.length - 1)];
        seen.looks += 1;
        return look === "!" ? Promise.reject(new Error("no answer")) : Promise.resolve(look === "+");
      },
      claim: () => Promise.resolve(((seen.claimed += 1), way)),
      goBackTo: (id: string) => (broken ? Promise.reject(new Error("https://made-up-secret")) : Promise.resolve(void seen.wentBackTo.push(id))),
      tell: (words: string) => void seen.told.push(words),
      wait: (ms: number) => Promise.resolve(void (seen.waited += ms)),
    },
  };
}

it("leaves a good version alone for 15 minutes, and then stops", async () => {
  const { seen, watched } = site("+");
  expect(await watchRelease(watched)).toBe("well");
  expect(seen).toMatchObject({ looks: 30, claimed: 0, told: [], waited: 29 * 30_000 });
});

it("does not mind one or two bad looks", async () => {
  const { seen, watched } = site("--+-!+");
  expect(await watchRelease(watched)).toBe("well");
  expect(seen.claimed).toBe(0);
});

it("goes back once after three bad looks in a row, and says so", async () => {
  const { seen, watched } = site("+-!-+");
  expect(await watchRelease(watched)).toBe("wentBack");
  expect(seen).toMatchObject({ claimed: 1, wentBackTo: ["made-up-1"], looks: 5 });
  expect(seen.told).toHaveLength(1);
  expect(seen.told[0]).toContain("is back and works");
});

it("does nothing more when the older one fails too", async () => {
  const { seen, watched } = site("-");
  expect(await watchRelease(watched)).toBe("stillFailing");
  expect(seen).toMatchObject({ claimed: 1, wentBackTo: ["made-up-1"], looks: 6 });
  expect(seen.told).toHaveLength(1);
  expect(seen.told[0]).toContain("Nothing more is tried");
});

it.each(["taken", "nothingBefore", "incompatible", "unknown"] as const)("only tells people when the database says %s", async (outcome) => {
  const { seen, watched } = site("-", { way: { outcome } });
  expect(await watchRelease(watched)).toBe("stayed");
  expect(seen).toMatchObject({ wentBackTo: [], looks: 3 });
  expect(seen.told).toHaveLength(1);
});

it("says when the way back itself failed, without the words of the hosting", async () => {
  const { seen, watched } = site("-", { broken: true });
  expect(await watchRelease(watched)).toBe("stillFailing");
  expect(seen.told[0]).toContain("by hand");
  expect(seen.told[0]).not.toContain("secret");
});
