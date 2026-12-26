"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { z } from "zod";
import type { Player as PlayerAddress, transcriptSchema } from "../../contracts/materials";
import styles from "./learning.module.css";

export type Transcript = z.infer<typeof transcriptSchema>;

/** What the page can ask of either player. */
export type PlayerControls = {
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setSpeed: (speed: number) => void;
};

type PlayerProps = {
  /** Works for a short time. It is never kept, logged or put in the page's address. */
  player: PlayerAddress;
  title: string;
  startAt: number;
  speed: number;
  transcripts: readonly Transcript[];
  languageNames: Readonly<Record<Transcript["language"], string>>;
  controls: Ref<PlayerControls>;
  /** Our speed control shows only where this player can do it. */
  onReady?: (can: { speed: boolean }) => void;
  onTime?: (seconds: number) => void;
  onPlaying?: (isPlaying: boolean) => void;
  onEnded?: () => void;
  onFailed: () => void;
};

/** One player, whoever serves the video. It starts by itself, because the person has just pressed play. */
export function Player(props: PlayerProps) {
  return props.player.kind === "bunny" ? (
    <BunnyPlayer {...props} address={props.player.embedUrl} />
  ) : (
    <SimulatedPlayer {...props} address={props.player.src} />
  );
}

type VersionProps = PlayerProps & { address: string };

/** The newest functions, for listeners that are attached only once. */
function useLatest<T>(value: T) {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  return latest;
}

/** The made-up video service: the browser's own player. Its captions are the transcript. */
function SimulatedPlayer({ address, title, transcripts, languageNames, controls, ...props }: VersionProps) {
  const video = useRef<HTMLVideoElement>(null);
  const latest = useLatest(props);
  useImperativeHandle(controls, () => ({
    play: () => void video.current?.play().catch(() => {}),
    pause: () => video.current?.pause(),
    seek: (seconds) => {
      if (video.current) video.current.currentTime = seconds;
    },
    setSpeed: (speed) => {
      if (video.current) video.current.playbackRate = speed;
    },
  }));
  useEffect(() => {
    const element = video.current!;
    for (const { language, cues } of transcripts) {
      if ([...element.textTracks].some((track) => track.language === language)) continue;
      const track = element.addTextTrack("captions", languageNames[language], language);
      for (const { from, to, text } of cues) track.addCue(new VTTCue(from, to, text));
      track.mode = "disabled";
    }
  }, [transcripts, languageNames]);
  return (
    <video
      ref={video}
      src={address}
      controls
      autoPlay
      playsInline
      aria-label={title}
      className={styles.video}
      onLoadedMetadata={({ currentTarget }) => {
        const { startAt, speed, onReady } = latest.current;
        if (startAt > 0 && startAt < currentTarget.duration) currentTarget.currentTime = startAt;
        currentTarget.playbackRate = speed;
        onReady?.({ speed: true });
      }}
      onTimeUpdate={({ currentTarget }) => latest.current.onTime?.(currentTarget.currentTime)}
      onPlay={() => latest.current.onPlaying?.(true)}
      onPause={() => latest.current.onPlaying?.(false)}
      onEnded={() => latest.current.onEnded?.()}
      onError={() => latest.current.onFailed()}
    />
  );
}

/** How Bunny's player and the page around it talk: https://github.com/embedly/player.js/blob/master/SPEC.rst */
const protocol = { context: "player.js", version: "0.0.11" };
type Message = { context?: unknown; event?: unknown; value?: unknown };

function readMessage(data: unknown): Message | null {
  if (typeof data !== "string") return (data as Message | null) ?? null;
  try {
    return JSON.parse(data) as Message;
  } catch {
    return null;
  }
}

/**
 * Bunny's own player in a frame. Its menu has quality and captions. We listen for the time, and can seek, pause and set the speed.
 * Not yet tried with the real company.
 */
function BunnyPlayer({ address, title, controls, ...props }: VersionProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useLatest(props);
  const send = (method: string, value?: unknown) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ ...protocol, method, ...(value !== undefined && { value }) }), new URL(address).origin);
  useImperativeHandle(controls, () => ({
    play: () => send("play"),
    pause: () => send("pause"),
    seek: (seconds) => send("setCurrentTime", seconds),
    setSpeed: (speed) => send("setPlaybackRate", speed),
  }));

  useEffect(() => {
    const { origin } = new URL(address);
    const say = (method: string, value?: unknown) =>
      frame.current?.contentWindow?.postMessage(JSON.stringify({ ...protocol, method, ...(value !== undefined && { value }) }), origin);
    const hear = ({ source, origin: from, data }: MessageEvent) => {
      if (from !== origin || source !== frame.current?.contentWindow) return;
      const message = readMessage(data);
      if (message?.context !== protocol.context) return;
      const { startAt, speed, onReady, onTime, onPlaying, onEnded, onFailed } = latest.current;
      const value = message.value as { methods?: unknown; seconds?: unknown } | null | undefined;
      switch (message.event) {
        case "ready": {
          for (const event of ["timeupdate", "play", "pause", "ended", "error"]) say("addEventListener", event);
          const canSetSpeed = Array.isArray(value?.methods) && value.methods.includes("setPlaybackRate");
          if (startAt > 0) say("setCurrentTime", startAt);
          if (canSetSpeed && speed !== 1) say("setPlaybackRate", speed);
          say("play");
          return onReady?.({ speed: canSetSpeed });
        }
        case "timeupdate":
          return typeof value?.seconds === "number" ? onTime?.(value.seconds) : undefined;
        case "play":
          return onPlaying?.(true);
        case "pause":
          return onPlaying?.(false);
        case "ended":
          return onEnded?.();
        case "error":
          return onFailed();
      }
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [address, latest]);
  return (
    <iframe
      ref={frame}
      src={address}
      title={title}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen
      className={styles.video}
    />
  );
}
