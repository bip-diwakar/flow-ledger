import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: "Flow Ledger",
  description: "One workspace per client, one living diagnosis.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
