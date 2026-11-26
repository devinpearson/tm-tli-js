import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Verify a certificate | TLI Training",
  description: "Check a Toastmasters Leadership Institute certificate code.",
  // Each result names a person: keep these pages out of search engines.
  robots: { index: false, follow: false },
};

export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-2xl items-center px-4">
          <p className="text-sm font-semibold">Toastmasters Leadership Institute</p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
