import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import type { EmailConfig } from "next-auth/providers/email";
import nodemailer from "nodemailer";

import { authConfig } from "@/lib/auth.config";
import { prisma } from "@/lib/prisma";

function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

const emailProvider: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  from: process.env.EMAIL_FROM ?? "TLI Training <noreply@tli.local>",
  maxAge: 24 * 60 * 60,
  async sendVerificationRequest({ identifier, url }) {
    if (!process.env.EMAIL_SERVER) {
      console.log(`\n[TLI] Magic link for ${identifier}:\n${url}\n`);
      return;
    }

    const transport = nodemailer.createTransport(process.env.EMAIL_SERVER);
    await transport.sendMail({
      to: identifier,
      from: process.env.EMAIL_FROM ?? "TLI Training <noreply@tli.local>",
      subject: "Sign in to TLI Training",
      text: `Sign in to TLI Training\n\n${url}\n\nThis link expires soon.`,
      html: `<p>Sign in to TLI Training</p><p><a href="${url}">Click here to sign in</a></p><p>This link expires soon.</p>`,
    });
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  // JWT keeps middleware Edge-compatible (database sessions need Prisma on Edge)
  session: { strategy: "jwt" },
  providers: [emailProvider],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user }) {
      if (!user.email) return false;

      const email = user.email.toLowerCase();
      const existingUser = await prisma.user.findUnique({
        where: { email },
      });

      // Registration creates the account; magic link is sign-in only.
      if (!existingUser) {
        return false;
      }

      const adminEmails = getAdminEmails();
      if (adminEmails.includes(email) && existingUser.role !== "ADMIN") {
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
