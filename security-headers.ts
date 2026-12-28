/**
 * What every answer tells the browser to refuse. `next.config.ts` adds them. They are fixed when the site is built, so
 * the build needs `FILES_ENDPOINT` too, or browsers refuse to send files there.
 *
 * Scripts written into the page stay allowed. Next.js puts its data into every page that way, and most of our pages are
 * built in advance, so they cannot carry a new secret word for each visit. No page of ours writes HTML from data.
 */
const isDevelopment = process.env.NODE_ENV === "development";

/** Bunny Stream: its player, and where a tutor's browser sends a video. */
const player = "https://player.mediadelivery.net";
const videoUploads = "https://video.bunnycdn.com";
/** Where a browser sends a file with a signed address that works once. */
const fileUploads = process.env.FILES_ENDPOINT ? [new URL(process.env.FILES_ENDPOINT).origin] : [];
/** What stands in for both in the browser tests. Nothing on the internet can ever have an address like this. */
const testUploads = process.env.APP_ENV === "production" ? [] : ["https://uploads.example.invalid"];

const policy: Record<string, readonly string[]> = {
  "default-src": ["'self'"],
  // `wasm-unsafe-eval` lets the PDF reader decode pictures. It does not let text become a script.
  "script-src": ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", ...(isDevelopment ? ["'unsafe-eval'"] : [])],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:"],
  "font-src": ["'self'", "data:"],
  "media-src": ["'self'", "blob:"],
  "worker-src": ["'self'", "blob:"],
  "connect-src": ["'self'", videoUploads, ...fileUploads, ...testUploads, ...(isDevelopment ? ["ws:"] : [])],
  // Our own only for the stand-in for the video company.
  "frame-src": ["'self'", player],
  "frame-ancestors": ["'none'"],
  "form-action": ["'self'"],
  "base-uri": ["'none'"],
  "object-src": ["'none'"],
};

export const securityHeaders = {
  "Content-Security-Policy": Object.entries(policy).map(([name, sources]) => `${name} ${sources.join(" ")}`).join("; "),
  // A year. Browsers ignore it without HTTPS, so it does nothing on a computer of our own.
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  // For browsers that do not know `frame-ancestors`.
  "X-Frame-Options": "DENY",
  // The video company checks which site shows its player. It learns the site, and never which page.
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": `camera=(), microphone=(), geolocation=(), payment=(), usb=(), autoplay=(self "${player}"), fullscreen=(self "${player}"), encrypted-media=(self "${player}"), picture-in-picture=(self "${player}")`,
} as const;
