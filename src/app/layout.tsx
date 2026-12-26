import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../components/tokens/tokens.css";
import { en } from "../i18n/messages/en";

export const metadata: Metadata = {
  title: en.brand.name,
  icons: "data:,", // No icon yet. This stops browsers asking for a missing /favicon.ico.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
