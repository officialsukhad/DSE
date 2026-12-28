import type { ReactNode } from "react";
import type { Banner } from "../../contracts/campaigns";
import styles from "./banner.module.css";

type BannerViewProps = Pick<Banner, "title" | "words" | "picture" | "phonePicture"> & {
  /** The button that leads on. */
  action?: ReactNode;
  /** The button that hides it. */
  hide?: ReactNode;
  isStrip?: boolean;
  lang?: string;
};

/** How a banner looks. Its own width decides the form, so that staff can see both beside each other. */
export function BannerView({ title, words, picture, phonePicture, action, hide, isStrip = false, lang }: BannerViewProps) {
  const narrow = phonePicture ?? picture;
  return (
    <div className={styles.frame} lang={lang}>
      <div className={`${styles.banner} ${isStrip ? styles.strip : ""}`}>
        <div className={styles.text}>
          <strong className={styles.title}>{title}</strong>
          {words && <p>{words}</p>}
          {(action || hide) && (
            <div className={styles.buttons}>
              {action}
              {hide}
            </div>
          )}
        </div>
        {!isStrip && (picture || narrow ? (
          <>
            {picture && <Picture picture={picture} className={styles.wide!} />}
            {narrow && <Picture picture={narrow} className={picture ? styles.narrow! : ""} />}
          </>
        ) : (
          <Drawing />
        ))}
      </div>
    </div>
  );
}

function Picture({ picture: { url, width, height, description }, className }: { picture: NonNullable<Banner["picture"]>; className: string }) {
  // Site pictures have an address that never changes and a size of their own, and Cloudflare serves them as they are.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={description} width={width} height={height} loading="lazy" className={`${styles.picture} ${className}`} />;
}

/** The drawing of the site, for a banner without a picture: a page, a pencil and a star. */
function Drawing() {
  return (
    <svg viewBox="0 0 160 100" aria-hidden="true" className={styles.drawing}>
      <rect x="28" y="14" width="66" height="76" rx="4" className={styles.paper} />
      <path d="M40 32h42M40 44h42M40 56h28" className={styles.line} />
      <path d="m84 82 34-46 10 7-34 46-13 5z" className={styles.pencil} />
      <path d="m132 12 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" className={styles.star} />
    </svg>
  );
}
