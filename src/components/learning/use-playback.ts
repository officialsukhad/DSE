import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { playbackSchema, progressResponseSchema, type Playback } from "../../contracts/learning";
import { callApi } from "../identity/api-client";
import { viewerResource } from "../identity/resource";
import { sessionHasEnded } from "../identity/session-return";
import { useRequest } from "../identity/use-request";
import { Watched } from "./watched";

const reportEverySeconds = 15;
/** The new address is asked for this long before the old one ends. */
const secondsAhead = 30;
/** A wrong clock on the computer must not lead to one request after another. */
const shortestLifeSeconds = 60;

type Progress = z.infer<typeof progressResponseSchema>;
type Playing = { playback: Playback; startAt: number; since: number };

/**
 * Plays the video of a lesson: asks for its address when the student presses play, tells the server what was watched, and
 * asks for a new address before the old one ends. The address stays in the memory of this page.
 */
export function usePlayback(lessonPath: `/${string}`, onProgress: (progress: Progress) => void) {
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [playing, setPlaying] = useState<Playing | null>(null);
  /** Where "go on" starts, once the student has begun here. */
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  const [isGone, setIsGone] = useState(false);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const now = useRef({ id: null as string | null, sequence: 0, position: 0, reported: -1, isPlaying: false, isReporting: false });
  const watched = useRef(new Watched());
  const tellProgress = useRef(onProgress);

  const stop = () => {
    now.current.isPlaying = false;
    setStoppedAt(now.current.position);
    setPlaying(null);
  };

  const report = async (outlivesPage = false) => {
    const state = now.current;
    // One at a time, because an older report that arrives last would not count.
    if (!state.id || (state.isReporting && !outlivesPage)) return;
    const { id } = state;
    const parts = watched.current.take();
    const position = Math.floor(state.position);
    if (parts.length === 0 && position === state.reported) return;
    state.isReporting = true;
    const result = await callApi({
      method: "PUT",
      path: `/playbacks/${encodeURIComponent(id)}/progress`,
      body: { sequence: ++state.sequence, positionSeconds: position, watched: parts },
      reply: progressResponseSchema,
      outlivesPage,
    });
    state.isReporting = false;
    if (result.ok) {
      state.reported = position;
      setIsUnsaved(false);
      tellProgress.current(result.data);
    } else if (result.failure.code === "NOT_FOUND") {
      if (state.id !== id) return;
      state.id = null;
      stop();
      setIsGone(true);
    } else {
      watched.current.putBack(parts);
      setIsUnsaved(true);
      if (sessionHasEnded(result.failure)) void viewerResource.load();
    }
  };

  /** From a place, or from where the server says. */
  const start = async (at: number | null) => {
    await report();
    const result = await send({ method: "POST", path: `${lessonPath}/playback`, body: { replaces: now.current.id }, reply: playbackSchema, isKeyed: true });
    if (!result) return;
    if (!result.ok) {
      if (result.failure.code === "NOT_FOUND") {
        now.current.id = null;
        setPlaying(null);
        setIsGone(true);
      }
      return;
    }
    const playback = result.data;
    const startAt = at ?? playback.resumeAt;
    watched.current.pause();
    now.current = { id: playback.playbackId, sequence: 0, position: startAt, reported: startAt, isPlaying: false, isReporting: false };
    setPlaying({ playback, startAt, since: Date.now() });
  };

  const latest = useRef({ report, start, stop });
  useEffect(() => {
    latest.current = { report, start, stop };
    tellProgress.current = onProgress;
  });

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => now.current.isPlaying && void latest.current.report(), reportEverySeconds * 1000);
    const wait = Math.max(Date.parse(playing.playback.asksAgainAt) - Date.now() - secondsAhead * 1000, shortestLifeSeconds * 1000);
    const renew = setTimeout(
      () => {
        if (now.current.isPlaying) void latest.current.start(now.current.position);
        // Paused: a new address is only asked for when the student goes on.
        else latest.current.stop();
      },
      Math.min(wait, 2 ** 31 - 1),
    );
    return () => {
      clearInterval(timer);
      clearTimeout(renew);
    };
  }, [playing]);

  // Leaving the page, the tab or the browser.
  useEffect(() => {
    const leave = () => document.visibilityState === "hidden" && void latest.current.report(true);
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      void latest.current.report(true);
    };
  }, []);

  return {
    playing,
    start,
    isStarting: isPending,
    failure,
    waitSeconds,
    stoppedAt,
    isGone,
    isUnsaved,
    onTime(seconds: number) {
      now.current.position = seconds;
      if (now.current.isPlaying) watched.current.at(seconds);
    },
    onPlaying(isPlaying: boolean) {
      now.current.isPlaying = isPlaying;
      if (isPlaying) return;
      watched.current.pause();
      void report();
    },
    onFailed() {
      // An address that was good for a while has probably ended.
      const mayHaveEnded = playing !== null && Date.now() - playing.since > shortestLifeSeconds * 1000;
      const wasPlaying = now.current.isPlaying;
      stop();
      if (mayHaveEnded && wasPlaying) void start(now.current.position);
    },
  };
}
