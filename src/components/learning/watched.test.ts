import { describe, expect, it } from "vitest";
import { Watched } from "./watched";

const play = (watched: Watched, from: number, to: number) => {
  for (let time = from; time <= to; time += 0.25) watched.at(time);
};

describe("the watched parts of a video", () => {
  it("leave out what was skipped", () => {
    const watched = new Watched();
    play(watched, 0, 10);
    play(watched, 100, 105);
    play(watched, 50, 52);
    expect(watched.take()).toEqual([[0, 10], [50, 52], [100, 105]]);
    expect(watched.take()).toEqual([]);
  });

  it("go on without a gap after a report in the middle of a second", () => {
    const watched = new Watched();
    play(watched, 0, 10.75);
    expect(watched.take()).toEqual([[0, 10]]);
    play(watched, 11, 14);
    expect(watched.take()).toEqual([[10, 14]]);
  });

  it("count a part once, and go along with the next report when one is lost", () => {
    const watched = new Watched();
    play(watched, 0, 20);
    play(watched, 5, 25);
    const lost = watched.take();
    expect(lost).toEqual([[0, 25]]);
    watched.putBack(lost);
    play(watched, 25, 30);
    expect(watched.take()).toEqual([[0, 30]]);
  });

  it("start again after a pause, and send 50 parts at most", () => {
    const watched = new Watched();
    for (let part = 0; part < 60; part++) {
      watched.pause();
      play(watched, part * 10, part * 10 + 2);
    }
    expect(watched.take()).toHaveLength(50);
    expect(watched.take()).toHaveLength(10);
  });
});
