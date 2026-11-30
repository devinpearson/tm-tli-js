import { Award, BarChart3, BookOpen, CircleCheck, ListChecks, PlayCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/layout/site-footer";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { ButtonLink } from "@/components/ui/button-link";
import { MEMBER_PROFILE_URL } from "@/lib/toastmasters-links";

export const metadata: Metadata = {
  title: "TLI Training | Officer training for Toastmasters clubs",
  description:
    "Short video and reading lessons, quizzes and certificates for Toastmasters club officers and district leaders, run by the district for its members.",
};

const features = [
  {
    icon: PlayCircle,
    title: "Short lessons",
    text: "Video and reading lessons you can finish on your phone, a few minutes at a time. Pick up where you left off.",
  },
  {
    icon: ListChecks,
    title: "Quizzes",
    text: "Quick checks at the end of a lesson help the important points stick.",
  },
  {
    icon: Award,
    title: "Certificates",
    text: "Finish a course to get a certificate with a code anyone can check.",
  },
  {
    icon: BarChart3,
    title: "Counts for your club",
    text: "Completions are recorded for the district's officer-training rounds, so your club gets credit.",
  },
];

const steps = [
  {
    title: "Register",
    text: "Enter your Toastmasters member number, your club and your officer role. We email you a link to confirm your address. There's no password.",
  },
  {
    title: "Take your role's courses",
    text: "Your dashboard suggests the courses for your role. Watch, read and answer the quizzes in your own time.",
  },
  {
    title: "Get your certificate",
    text: "When a course is complete, download your certificate. Your completion shows up in the district's training reports for the current round.",
  },
];

const audiences = [
  "Club officers: President, Vice Presidents, Secretary, Treasurer and Sergeant at Arms, new or returning.",
  "Area, division and district leaders preparing for their role.",
  "District TLI organisers, who track which clubs have trained officers in each round.",
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/" className="text-sm font-semibold">
            TLI Training
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/login" className="text-sm font-medium text-primary">
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="bg-muted/30">
          <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
            <p className="text-sm font-medium text-primary">Toastmasters Leadership Institute</p>
            <h1 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Officer training for your club, on your phone
            </h1>
            <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
              TLI Training is the district&apos;s online training for Toastmasters club officers and
              district leaders: short video and reading lessons, quizzes and certificates, with your
              progress tracked for the district&apos;s officer-training rounds.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <ButtonLink href="/register" size="lg" className="sm:w-auto">
                Register
              </ButtonLink>
              <ButtonLink href="/login" size="lg" variant="outline" className="sm:w-auto">
                Sign in
              </ButtonLink>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Already registered? Signing in sends a link to your email.
            </p>
          </div>
        </section>

        <section aria-labelledby="what-heading" className="mx-auto max-w-5xl px-4 py-12">
          <h2 id="what-heading" className="text-2xl font-semibold tracking-tight">
            What&apos;s in it
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {features.map(({ icon: Icon, title, text }) => (
              <li key={title} className="rounded-xl border bg-card p-5 text-card-foreground">
                <Icon className="size-6 text-primary" aria-hidden="true" />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="how-heading" className="border-y bg-muted/30">
          <div className="mx-auto max-w-5xl px-4 py-12">
            <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
              How it works
            </h2>
            <ol className="mt-6 grid gap-6 sm:grid-cols-3">
              {steps.map((step, index) => (
                <li key={step.title} className="flex gap-4 sm:flex-col sm:gap-3">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold">
                      <span className="sr-only">Step {index + 1}: </span>
                      {step.title}
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="who-heading" className="mx-auto max-w-5xl px-4 py-12">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <h2 id="who-heading" className="text-2xl font-semibold tracking-tight">
                Who it&apos;s for
              </h2>
              <ul className="mt-4 space-y-3">
                {audiences.map((audience) => (
                  <li key={audience} className="flex gap-3 text-sm">
                    <CircleCheck
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span>{audience}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm text-muted-foreground">
                You&apos;ll need your Toastmasters member number to register. Find it on{" "}
                <a
                  href={MEMBER_PROFILE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  your toastmasters.org profile
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                .
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5 text-card-foreground">
              <BookOpen className="size-6 text-primary" aria-hidden="true" />
              <h2 className="mt-3 text-lg font-semibold">Checking a certificate?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Every TLI Training certificate has a code. Enter it to see who completed which
                course, and when.
              </p>
              <ButtonLink href="/verify" variant="outline" className="mt-4 w-full sm:w-auto">
                Check a certificate
              </ButtonLink>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-4 pb-12">
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            TLI Training is run by the district for its members. It isn&apos;t an official
            Toastmasters International site, and its certificates record this training, not
            Toastmasters International awards. Read the{" "}
            <Link href="/terms" className="font-medium text-primary underline underline-offset-2">
              Terms of Use
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" className="font-medium text-primary underline underline-offset-2">
              Privacy notice
            </Link>{" "}
            to see what&apos;s stored and who can see it.
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
