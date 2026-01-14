import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Smart Issue Board",
  description: "Simple production-ready issue board with Firebase backend"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}

