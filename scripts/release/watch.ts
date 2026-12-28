/**
 * Looks at a new version for its first minutes, and goes back to the one before if it fails three times in a row. It does
 * so once, whatever happens then. It changes nothing in the database but the list of releases.
 */

export type WayBack =
  | { readonly outcome: "goBack"; readonly deploymentId: string; readonly sha: string }
  /** `taken`: someone else did it already, or it was done once before. */
  | { readonly outcome: "taken" | "nothingBefore" | "incompatible" | "unknown" };

export interface Watched {
  /** One look at the site from outside, as a visitor. */
  readonly isWell: () => Promise<boolean>;
  /** Claims the one way back in the database, so that two of these never both do it. */
  readonly claim: () => Promise<WayBack>;
  /** The one step that really puts the version before back. The hosting's own command, or a stand-in. */
  readonly goBackTo: (deploymentId: string) => Promise<void>;
  /** Both people have to hear this. */
  readonly tell: (words: string) => Promise<void> | void;
  readonly wait: (ms: number) => Promise<void>;
}

export const watchRules = { minutes: 15, everySeconds: 30, failsInARow: 3 } as const;

export type WatchResult = "well" | "wentBack" | "stillFailing" | "stayed";

export async function watchRelease({ isWell, claim, goBackTo, tell, wait }: Watched, rules: { readonly minutes: number; readonly everySeconds: number; readonly failsInARow: number } = watchRules): Promise<WatchResult> {
  const looks = Math.ceil((rules.minutes * 60) / rules.everySeconds);
  /** True as soon as it failed that many times in a row. */
  const fails = async (most: number, untilWell: boolean): Promise<boolean> => {
    let inARow = 0;
    for (let look = 0; look < most; look += 1) {
      if (look > 0) await wait(rules.everySeconds * 1000);
      if (await isWell().catch(() => false)) {
        if (untilWell) return false;
        inARow = 0;
      } else if ((inARow += 1) === rules.failsInARow) return true;
    }
    return false;
  };

  if (!(await fails(looks, false))) return "well";
  const way = await claim();
  if (way.outcome !== "goBack") {
    await tell({
      taken: "The new version fails its checks. It was put back once already, so nothing more is done by itself. Someone has to look now.",
      nothingBefore: "The new version fails its checks, and there is none before it. Someone has to look now.",
      incompatible: "The new version fails its checks. The one before cannot work with the database as it is now, so it was not put back. Someone has to look now.",
      unknown: "The new version fails its checks, and it is not in the list of releases. Nothing was put back. Someone has to look now.",
    }[way.outcome]);
    return "stayed";
  }
  try {
    await goBackTo(way.deploymentId);
  } catch {
    // What the hosting says can hold an address or a key.
    await tell(`The new version fails its checks, and putting ${way.sha.slice(0, 7)} back did not work. Nothing more is tried. Someone has to do it by hand now.`);
    return "stillFailing";
  }
  if (await fails(rules.failsInARow, true)) {
    await tell(`The new version failed its checks. ${way.sha.slice(0, 7)} is back, and it fails as well. Nothing more is tried. Someone has to look now.`);
    return "stillFailing";
  }
  await tell(`The new version failed its checks. ${way.sha.slice(0, 7)} is back and works. The database was not changed back.`);
  return "wentBack";
}
