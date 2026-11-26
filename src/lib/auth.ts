import type { Adapter, AdapterUser } from "@auth/core/adapters";
import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import type { EmailConfig } from "next-auth/providers/email";
import nodemailer from "nodemailer";

import { isAdminEmail } from "@/lib/admin";
import { authConfig } from "@/lib/auth.config";
import { prisma } from "@/lib/prisma";
import {
  buildLinkEmail,
  type EmailAccountState,
  isPendingFresh,
  linkEmailKind,
  linkUseBlock,
  PENDING_REGISTRATION_TTL_MS,
} from "@/lib/registration";

const EMAIL_FROM = process.env.EMAIL_FROM ?? "TLI Training <noreply@tli.local>";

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

    if (!process.env.EMAIL_SERVER) {
      console.log(
        `\n[TLI] Email to ${identifier} (${kind}): ${message.subject}\n${message.text}\n`,
      );
      return;
    }

    const transport = nodemailer.createTransport(process.env.EMAIL_SERVER);
    await transport.sendMail({ to: identifier, from: EMAIL_FROM, ...message });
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
          name: pending.name,
          memberNumber: pending.memberNumber,
          clubNumber: pending.clubNumber,
          clubName: pending.clubName,
          district: pending.district,
          division: pending.division,
          area: pending.area,
          officerRole: pending.officerRole,
          termLabel: pending.termLabel,
          role: isAdminEmail(email) ? "ADMIN" : "LEARNER",
        },
      });
      await tx.pendingRegistration.delete({ where: { id: pending.id } });
      return created;
    });
    return user as AdapterUser;
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter,
  // JWT keeps middleware Edge-compatible (database sessions need Prisma on Edge)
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

      if (token.id && (user || trigger === "update")) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { role: true, memberNumber: true, name: true },
        });
        if (dbUser) {
          token.role = dbUser.role;
          token.memberNumber = dbUser.memberNumber;
          token.name = dbUser.name;
        }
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
