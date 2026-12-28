import type { Preferences } from "../../contracts/requests";
import styles from "./preferences.module.css";

const drawings: Record<Exclude<Preferences["avatar"], "none">, string> = {
  book: "M5 6h6a1 1 0 0 1 1 1v12a2 2 0 0 0-2-1H5zM19 6h-6a1 1 0 0 0-1 1v12a2 2 0 0 1 2-1h5z",
  pencil: "m5 19 1-4L16 5l3 3L9 18zM14 7l3 3",
  star: "m12 4 2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z",
  leaf: "M5 19C5 10 10 5 19 5c0 9-5 14-13 13M5 19l8-8",
  wave: "M3 9c3-3 6-3 9 0s6 3 9 0M3 15c3-3 6-3 9 0s6 3 9 0",
  mountain: "m3 19 6-11 4 7 2-3 6 7z",
  lantern: "M9 5h6M12 3v2M8 7h8c3 3 3 7 0 10H8c-3-3-3-7 0-10zM12 7v10M12 17v4",
};

/** One of our own drawings. It says nothing that is not beside it in words. */
export function Avatar({ avatar }: { avatar: Preferences["avatar"] }) {
  if (avatar === "none") return null;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={styles.avatar} data-avatar={avatar}>
      <path d={drawings[avatar]} />
    </svg>
  );
}
