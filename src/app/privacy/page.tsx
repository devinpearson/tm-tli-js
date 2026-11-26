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
  title: "Privacy notice | TLI Training",
  description:
    "What TLI Training stores about you, why, who can see it, how long it's kept and your rights.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

/** Something the district still has to decide or fill in, highlighted until it does. */
function ToConfirm({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded bg-amber-500/15 px-1 font-medium">
      [District to confirm: {children}]
    </span>
  );
}

const linkClass = "font-medium text-primary underline underline-offset-2";

export default async function PrivacyPage() {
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
          <h1 className="text-3xl font-semibold tracking-tight">Privacy notice</h1>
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
            approved and may change. Items marked &ldquo;District to confirm&rdquo; still need an
            answer.
          </p>
        ) : null}

        <p>
          TLI Training stores what it needs to run the district&apos;s officer training and nothing
          more. It has no advertising, analytics or tracking, and your information is not sold or
          used for marketing. This notice explains what is stored, why, who can see it, how long
          it&apos;s kept and what you can do about it. It is written with South Africa&apos;s
          Protection of Personal Information Act (POPIA) and the EU and UK General Data Protection
          Regulation (GDPR) in mind.
        </p>

        <Section title="Who is responsible">
          <p>
            TLI Training is run by the district for its members; it is not an official Toastmasters
            International site. The district is responsible for your information (the
            &ldquo;responsible party&rdquo; under POPIA, the &ldquo;controller&rdquo; under GDPR).{" "}
            <ToConfirm>the district&apos;s name and the person or body acting for it</ToConfirm>
          </p>
          <p>Questions, requests and complaints: {contact}.</p>
        </Section>

        <Section title="What is stored">
          <ul>
            <li>
              <strong>Your account:</strong> your name, email address, Toastmasters member number,
              club, officer role and term, as you enter them when you register or edit your profile;
              whether you want reminder emails; and which version of the Terms of Use and this
              notice you agreed to, and when.
            </li>
            <li>
              <strong>Your club&apos;s details:</strong> when you choose your club, its name,
              district, division and area are looked up from the Toastmasters reports data the
              district uses. Only the club number is sent for that lookup, never your own details.
            </li>
            <li>
              <strong>Your learning:</strong> how far you have got in each course and lesson (how
              much of each video you watched and where you stopped), reading lessons you marked as
              read, your quiz answers and scores, and any confirmation you gave that you completed a
              course.
            </li>
            <li>
              <strong>Completions and certificates:</strong> each course you complete, the date, its
              certificate code, and a copy of your name, member number, club, district, division,
              area and officer role at the time, so the record stays accurate if your details later
              change.
            </li>
            <li>
              <strong>If you register but don&apos;t confirm:</strong> the details you entered are
              kept for up to about a week so the emailed link can finish your registration, then
              deleted.
            </li>
            <li>
              <strong>District administrators:</strong> files they upload for lessons (with the file
              name, size and who uploaded it), and an audit log of changes they make to other
              people&apos;s records (such as resetting progress or changing a role), recorded with
              the administrator&apos;s name and email.
            </li>
            <li>
              <strong>Technical records:</strong> one-time sign-in links (they expire after 24
              hours); the web server&apos;s logs, which include IP addresses, pages requested and
              errors; and, briefly and only in memory, IP addresses and email addresses to limit how
              often registration and sign-in can be tried.
            </li>
          </ul>
        </Section>

        <Section title="Why it's used">
          <ul>
            <li>
              To run the training: sign you in, save your progress, mark lessons and courses
              complete, and issue certificates.
            </li>
            <li>
              To report on officer training: district leaders see which officers in which clubs,
              areas and divisions have completed training in each training round, to support clubs
              and to track the district&apos;s officer-training goals.
            </li>
            <li>
              To email you: sign-in links, your certificate when you complete a course and, if you
              leave them on, occasional reminders about courses you started.
            </li>
            <li>To keep the site secure and working, and to prevent abuse.</li>
          </ul>
        </Section>

        <Section title="Legal basis">
          <p>
            We use your information because it is needed to provide the training you registered for,
            and because the district has a legitimate interest in training its club officers and
            reporting on that training, in a way members would reasonably expect. Reminder emails
            rely on your consent, which you can withdraw at any time from your profile or with the
            unsubscribe link in each reminder. When you register you also confirm that you have read
            this notice.{" "}
            <ToConfirm>
              that these are the right grounds under POPIA section 11 and GDPR Article 6
            </ToConfirm>
          </p>
        </Section>

        <Section title="Who can see it">
          <ul>
            <li>
              <strong>You</strong> can see your own details, progress and certificates.
            </li>
            <li>
              <strong>District administrators</strong> (district leaders appointed to run TLI
              Training) can see every learner&apos;s details, progress, quiz results and
              completions, and can download reports of them.
            </li>
            <li>
              <strong>Anyone with a certificate code</strong> can check it on the{" "}
              <Link href="/verify" className={linkClass}>
                certificate check
              </Link>{" "}
              page, which shows only the name on the certificate, the course, the completion date
              and the training round. It never shows email addresses, member numbers or clubs.
            </li>
            <li>
              <strong>Service providers</strong> who host the site and deliver its email process
              your information only to provide those services. The people who maintain the site can
              reach the database to run and fix it, and don&apos;t use it for anything else.
            </li>
          </ul>
          <p>
            This site doesn&apos;t send your information to Toastmasters International. District
            leaders may use the training figures in their own Toastmasters reporting.
          </p>
        </Section>

        <Section title="Videos from YouTube and Vimeo">
          <p>
            Some lessons play videos hosted on YouTube or Vimeo. When you open one of those lessons,
            the video player is loaded from that company, which receives your IP address and may set
            its own cookies, under its own privacy policy. Lessons with videos stored on this site
            don&apos;t involve anyone else.
          </p>
        </Section>

        <Section title="Where it's stored">
          <p>
            Your information is stored in a database on a server rented from Hetzner Online.{" "}
            <ToConfirm>
              the server&apos;s country, and whether that counts as a transfer outside South Africa
              (POPIA section 72) or the EU
            </ToConfirm>{" "}
            Email is sent through{" "}
            <ToConfirm>the email provider and where it processes data</ToConfirm>. The connection to
            the site is encrypted (https), and only the site and its maintainers can reach the
            database.
          </p>
        </Section>

        <Section title="How long it's kept">
          <ul>
            <li>
              Your account, progress and certificates: until you delete your account, or the
              district removes it.{" "}
              <ToConfirm>whether inactive accounts are removed after a set time</ToConfirm>
            </li>
            <li>Unconfirmed registrations: about a week.</li>
            <li>
              Audit log entries, including a short note that an account was deleted (with the
              person&apos;s name, email and member number):{" "}
              <ToConfirm>how long the audit log is kept</ToConfirm>
            </li>
            <li>
              Web server logs and database backups: <ToConfirm>how long each is kept</ToConfirm>
            </li>
          </ul>
        </Section>

        <Section title="Your rights">
          <p>You can:</p>
          <ul>
            <li>
              <strong>See and download your information:</strong> &ldquo;Download my data&rdquo; on
              your{" "}
              <Link href="/profile" className={linkClass}>
                profile
              </Link>{" "}
              gives you a file of everything stored about you.
            </li>
            <li>
              <strong>Correct it:</strong> edit your name, club, role and term on your profile. To
              change your member number or email address, contact {contact}.
            </li>
            <li>
              <strong>Delete it:</strong> &ldquo;Delete my account&rdquo; on your profile deletes
              your account, progress, quiz answers and certificates straight away (certificate check
              links stop working). Copies in backups disappear as the backups are replaced.
            </li>
            <li>
              <strong>Stop reminder emails:</strong> turn them off on your profile or use the
              unsubscribe link in any reminder.
            </li>
            <li>
              <strong>Object or ask questions:</strong> contact {contact} to object to how your
              information is used, to ask for it to be restricted, or for anything the profile
              doesn&apos;t cover.
            </li>
            <li>
              <strong>Complain:</strong> if you aren&apos;t happy with the answer, you can complain
              to the Information Regulator in South Africa, or to the data protection authority
              where you live.
            </li>
          </ul>
        </Section>

        <Section title="Cookies and browser storage">
          <p>
            TLI Training uses only the cookies it needs to sign you in: the session cookie that
            keeps you signed in, and short-lived security cookies used while you sign in. There are
            no analytics, advertising or tracking cookies, so there is no cookie banner. If you
            choose a light or dark theme, that choice is saved in your browser only. YouTube and
            Vimeo players may set their own cookies, as explained above.
          </p>
        </Section>

        <Section title="Changes to this notice">
          <p>
            If this notice changes in a way that matters, we&apos;ll update the version and date at
            the top and may ask you to confirm you&apos;ve read it again. See also the{" "}
            <Link href="/terms" className={linkClass}>
              Terms of Use
            </Link>
            .
          </p>
        </Section>

        <Section title="Contact">
          <p>Privacy questions and requests: {contact}.</p>
        </Section>
      </main>

      <SiteFooter />
    </div>
  );
}
