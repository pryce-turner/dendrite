import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dendrite",
  description: "An infinite learning feed backed by an Obsidian knowledge graph, with spaced-repetition action potentials.",
};

// viewport-fit=cover makes env(safe-area-inset-*) report real values, which the
// lock bar and bottom sheets use to clear the iPhone home indicator.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f7f4ee" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
