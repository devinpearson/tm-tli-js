import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { SiteFooter } from "@/components/layout/site-footer";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { auth } from "@/lib/auth";
import {
  LEGAL_CONTACT_FALLBACK,
  LEGAL_IS_DRAFT,
  LEGAL_LAST_UPDATED,
  legalContactEmail,
  TERMS_VERSION,
} from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of Use | TLI Training",
  description:
    "The terms for using TLI Training, the district's officer training for Toastmasters.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

const linkClass = "font-medium text-primary underline underline-offset-2";

export default async function TermsPage() {
  const signedIn = !!(await auth())?.user;
  // LEGAL_CONTACT_EMAIL is read when the page is requested, not when it is built.
  await connection();
  const contactEmail = legalContactEmail();
  const contact = contactEmail ? (
    <a href={`mailto:${contactEmail}`} className={linkClass}>
      {contactEmail}
    </a>
  ) : (
    LEGAL_CONTACT_FALLBACK
  );

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <Link href="/" className="text-sm font-semibold">
            TLI Training
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href={signedIn ? "/dashboard" : "/login"}
              className="text-sm font-medium text-primary"
            >
              {signedIn ? "Dashboard" : "Sign in"}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-8 text-sm leading-relaxed sm:text-base [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-2">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Terms of Use</h1>
          <p className="text-muted-foreground">
            Version {TERMS_VERSION} · Last updated {LEGAL_LAST_UPDATED}
          </p>
        </div>

        {LEGAL_IS_DRAFT ? (
          <p
            role="note"
            className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-4 font-medium"
          >
            Draft — to be reviewed by the district before launch. This text has not yet been
            approved and may change.
          </p>
        ) : null}

        <p>
          These terms explain how you may use TLI Training. By registering you agree to them. Read
          them together with the{" "}
          <Link href="/privacy" className={linkClass}>
            Privacy notice
          </Link>
          , which explains what is stored about you and who can see it.
        </p>

        <Section title="Who runs TLI Training">
          <p>
            TLI Training (the Toastmasters Leadership Institute training site) is run by the
            district for its members, by volunteer district leaders. In these terms &ldquo;we&rdquo;
            means the district and the people it appoints to run the site.
          </p>
          <p>
            It is <strong>not an official Toastmasters International site</strong> and is not
            endorsed by Toastmasters International. &ldquo;Toastmasters International&rdquo;,
            &ldquo;Toastmasters&rdquo; and the Toastmasters emblem are trademarks of Toastmasters
            International. Official education, rules and resources are on Toastmasters
            International&apos;s own website.
          </p>
        </Section>

        <Section title="Who can use it">
          <ul>
            <li>
              Members of Toastmasters clubs in the district, especially club officers, and area,
              division and district leaders.
            </li>
            <li>
              You need your own Toastmasters member number and your own email address. One account
              per person; don&apos;t register for someone else or with someone else&apos;s member
              number.
            </li>
            <li>
              Keep your details (name, club, officer role and term) accurate. They decide which club
              your training counts for.
            </li>
          </ul>
        </Section>

        <Section title="Your account and signing in">
          <p>
            There are no passwords: you sign in with a link we email to you. Anyone who can read
            your email can sign in as you, so keep your email account secure and don&apos;t forward
            sign-in links. If you think someone else has used your account, tell {contact}.
          </p>
        </Section>

        <Section title="Taking courses">
          <ul>
            <li>
              Courses are for your own learning and your role in Toastmasters. Please don&apos;t
              copy or republish the course materials outside your club or district.
            </li>
            <li>
              Some courses ask you to confirm that you watched or read everything. Only confirm what
              is true: completions are used in the district&apos;s officer-training reports.
            </li>
            <li>
              Don&apos;t try to get around how progress is measured (for example by skipping through
              videos with a script).
            </li>
          </ul>
        </Section>

        <Section title="Certificates">
          <p>
            A TLI Training certificate shows that you completed a course on this site, on the date
            shown. It is issued by the district&apos;s TLI programme, not by Toastmasters
            International, and is not a Toastmasters International award or education credit.
            Whether a completion counts towards a club goal (such as officer training in the
            Distinguished Club Program) is for the district to decide under Toastmasters
            International&apos;s rules.
          </p>
          <p>
            Anyone with a certificate&apos;s code can check it on the{" "}
            <Link href="/verify" className={linkClass}>
              certificate check
            </Link>{" "}
            page. If a completion was recorded by mistake, district administrators may reset it.
          </p>
        </Section>

        <Section title="Content and videos">
          <p>
            The courses are written or chosen by the district and its volunteers. Some lessons play
            videos hosted on YouTube or Vimeo; those players are provided by YouTube and Vimeo under
            their own terms. Course content may reference Toastmasters International materials,
            which remain Toastmasters International&apos;s property.
          </p>
        </Section>

        <Section title="Acceptable use">
          <p>Please don&apos;t:</p>
          <ul>
            <li>use the site to harass anyone or to collect other people&apos;s details;</li>
            <li>try to get into accounts or areas that aren&apos;t yours;</li>
            <li>
              disrupt the site, probe it for weaknesses without the district&apos;s permission, or
              copy it with automated tools.
            </li>
          </ul>
          <p>
            We may suspend or remove an account that breaks these terms, or that doesn&apos;t belong
            to a member of the district.
          </p>
        </Section>

        <Section title="Availability and responsibility">
          <p>
            TLI Training is provided free of charge by volunteers, as it is. We try to keep it
            working and accurate, but we can&apos;t promise it will always be available, error-free
            or unchanged, and we may change or stop courses or the site. Keep your own copy of any
            certificate you need (you can download it, or download all your data from your profile).
          </p>
          <p>
            As far as the law allows, the district and its volunteers are not responsible for loss
            caused by using or not being able to use the site. Nothing in these terms takes away
            rights you have under laws that can&apos;t be excluded, such as consumer protection law.
          </p>
        </Section>

        <Section title="Ending your account">
          <p>
            You can delete your account at any time from your{" "}
            <Link href="/profile" className={linkClass}>
              profile
            </Link>{" "}
            (&ldquo;Your data&rdquo;). This deletes your progress and certificates too, and
            can&apos;t be undone.
          </p>
        </Section>

        <Section title="Changes to these terms">
          <p>
            If we change these terms in a way that matters, we&apos;ll update the version and date
            at the top of this page, and may ask you to agree again the next time you use the site.
          </p>
        </Section>

        <Section title="Contact">
          <p>Questions about these terms: {contact}.</p>
        </Section>
      </main>

      <SiteFooter />
    </div>
  );
}
