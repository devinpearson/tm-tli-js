import type { Adapter, AdapterUser } from "@auth/core/adapters";
import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import type { EmailConfig } from "next-auth/providers/email";

import { isAdminEmail } from "@/lib/admin";
import { authConfig } from "@/lib/auth.config";
import { EMAIL_FROM, sendEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  buildLinkEmail,
  type EmailAccountState,
  isPendingFresh,
  linkEmailKind,
  linkUseBlock,
  PENDING_REGISTRATION_TTL_MS,
  userFieldsFromPending,
} from "@/lib/registration";
import { applySessionUser, needsSessionRecheck } from "@/lib/session-check";

/** What the database says about an email address; see src/lib/registration.ts. */
async function getEmailAccountState(email: string): Promise<EmailAccountState> {
  const [user, pending] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.pendingRegistration.findUnique({
      where: { email },
      select: { memberNumber: true, updatedAt: true },
    }),
  ]);
  const holder = pending
    ? await prisma.user.findUnique({
        where: { memberNumber: pending.memberNumber },
        select: { email: true },
      })
    : null;
  return {
    hasAccount: !!user,
    pending,
    memberNumberTaken: !!holder && holder.email !== email,
  };
}

const emailProvider: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  from: EMAIL_FROM,
  maxAge: PENDING_REGISTRATION_TTL_MS / 1000,
  // Every request "succeeds" (see the signIn callback); what differs is this email, which only
  // the owner of the address reads. Unknown addresses are told to register instead of getting a
  // link, so nothing on the page reveals who has an account.
  async sendVerificationRequest({ identifier, url }) {
    const email = identifier.toLowerCase();
    const kind = linkEmailKind(await getEmailAccountState(email), new Date());
    const siteUrl = process.env.AUTH_URL ?? new URL(url).origin;
    const message = buildLinkEmail(kind, url, siteUrl);
    // Without EMAIL_SERVER (development) this prints the email, link included, to the log.
    // Nothing logged here includes the address or the link.
    let delivered: boolean;
    try {
      ({ delivered } = await sendEmail({ to: identifier, ...message }));
    } catch (error) {
      logger.error("Sign-in email could not be sent", { kind, error });
      throw error;
    }
    if (delivered) {
      logger.info("Sign-in email sent", { kind });
    } else if (process.env.NODE_ENV === "production") {
      logger.warn("EMAIL_SERVER is not set: the sign-in email was not sent", { kind });
    }
  },
};

const prismaAdapter = PrismaAdapter(prisma);

/**
 * Auth.js calls createUser when a link is used for an address with no User. The account is made
 * from that address's pending registration, which the signIn callback has already checked; the
 * checks are repeated in the transaction in case two links race.
 */
const adapter: Adapter = {
  ...prismaAdapter,
  async createUser(data: AdapterUser) {
    const email = data.email.toLowerCase();
    const user = await prisma.$transaction(async (tx) => {
      const pending = await tx.pendingRegistration.findUnique({ where: { email } });
      if (!pending || !isPendingFresh(pending, new Date())) {
        throw new Error("No pending registration for this email");
      }
      const holder = await tx.user.findUnique({
        where: { memberNumber: pending.memberNumber },
        select: { id: true },
      });
      if (holder) throw new Error("Member number already registered");

      const created = await tx.user.create({
        data: {
          email,
          emailVerified: data.emailVerified ?? new Date(),
          // Profile fields and the Terms of Use version agreed to at registration.
          ...userFieldsFromPending(pending),
          role: isAdminEmail(email) ? "ADMIN" : "LEARNER",
        },
      });
      await tx.pendingRegistration.delete({ where: { id: pending.id } });
      return created;
    });
    logger.info("Account created", { userId: user.id, role: user.role });
    return user as AdapterUser;
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter,
  // JWT sessions; the jwt callback re-checks the user (src/lib/session-check.ts).
  session: { strategy: "jwt" },
  providers: [emailProvider],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, email: emailCheck }) {
      if (!user.email) return false;

      const email = user.email.toLowerCase();

      // Asking for a link always succeeds, so the page can't be used to test which addresses
      // have accounts. sendVerificationRequest decides what the email says.
      if (emailCheck?.verificationRequest) return true;

      const existingUser = await prisma.user.findUnique({
        where: { email },
      });

      // A link was used by an address with no account: it may create one from a fresh pending
      // registration (createUser below), and otherwise goes back to the register page.
      if (!existingUser) {
        const block = linkUseBlock(await getEmailAccountState(email), new Date());
        return block ? `/register?error=${block}` : true;
      }

      // Admin pages and APIs re-read the role from the database on every request (see
      // requireAdmin in src/lib/admin.ts); the role copied into the token below is only a first
      // gate for the proxy and a hint for the UI.
      if (isAdminEmail(email) && existingUser.role !== "ADMIN") {
        await prisma.user.update({
          where: { id: existingUser.id },
          data: { role: "ADMIN" },
        });
        existingUser.role = "ADMIN";
      }

      user.id = existingUser.id;
      user.name = existingUser.name;
      user.role = existingUser.role;
      user.memberNumber = existingUser.memberNumber;

      return true;
    },
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.memberNumber = user.memberNumber;
      }

      // Look the user up again on sign-in, on update() and at least once a minute: a deleted
      // account ends the session, and the role and name stay current (src/lib/session-check.ts).
      const now = Date.now();
      if (token.id && (user || trigger === "update" || needsSessionRecheck(token, now))) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { role: true, memberNumber: true, name: true },
        });
        if (!dbUser) logger.info("Session ended: the account no longer exists");
        return applySessionUser(token, dbUser, now);
      }

      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as "LEARNER" | "ADMIN";
        session.user.memberNumber = token.memberNumber as string;
        if (token.name) session.user.name = token.name as string;
      }
      return session;
    },
  },
});
