type Part = [from: number, to: number];

/** A longer step than this between two reports of the player is a jump, also at double speed in a tab that is not in front. */
const longestStep = 3;
const mostParts = 50;

const joined = (parts: readonly Part[]): Part[] => {
  const result: Part[] = [];
  for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else result.push([from, to]);
  }
  return result;
};

/** Collects the parts of a video that were really played, in whole seconds, without what was skipped. */
export class Watched {
  private parts: Part[] = [];
  private last: number | null = null;

  /** The player is at this second now. */
  at(seconds: number) {
    const part = this.parts.at(-1);
    if (part && this.last !== null && seconds >= this.last && seconds - this.last <= longestStep) part[1] = seconds;
    else this.parts.push([seconds, seconds]);
    this.last = seconds;
  }

  /** What comes next does not go on from here. */
  pause() {
    this.last = null;
  }

  /** What to report now. The rest of a second waits for the next report. */
  take(): Part[] {
    const whole = joined(this.parts.map(([from, to]): Part => [Math.floor(from), Math.floor(to)]).filter(([from, to]) => to > from));
    const open = this.last === null ? null : this.parts.at(-1);
    this.parts = [];
    this.putBack(whole.slice(mostParts));
    if (open) this.parts.push([Math.max(open[0], Math.floor(open[1])), open[1]]);
    return whole.slice(0, mostParts);
  }

  /** A report did not arrive, so it goes with the next one. */
  putBack(parts: readonly Part[]) {
    this.parts.unshift(...parts.map((part): Part => [...part]));
  }
}
