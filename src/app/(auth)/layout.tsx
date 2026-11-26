import { SiteFooter } from "@/components/layout/site-footer";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col justify-center bg-muted/30 px-4 py-10">
      <div className="mx-auto mb-8 max-w-md text-center">
        <p className="text-sm font-medium text-primary">Toastmasters Leadership Institute</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">TLI Training</h1>
      </div>
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}
