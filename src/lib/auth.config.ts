import type { NextAuthConfig } from "next-auth";

export const authConfig = {
  trustHost: true,
  pages: {
    signIn: "/login",
    verifyRequest: "/login?verify=1",
  },
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const isLoggedIn = !!auth?.user;
      const isAuthRoute = pathname.startsWith("/login") || pathname.startsWith("/register");
      // Anyone may check a certificate code (src/app/verify).
      const isVerifyRoute = pathname === "/verify" || pathname.startsWith("/verify/");
      // One-click unsubscribe from reminder emails works without signing in (signed token).
      const isUnsubscribeRoute = pathname === "/unsubscribe";
      // The landing page and the legal pages are for everyone.
      const isLegalRoute = pathname === "/terms" || pathname === "/privacy";
      const isPublicRoute =
        pathname === "/" || isAuthRoute || isVerifyRoute || isUnsubscribeRoute || isLegalRoute;
      const isAdminRoute = pathname.startsWith("/admin");
      const isApiRoute = pathname.startsWith("/api/");
      const isAdminApiRoute = pathname.startsWith("/api/admin");
      const isAdmin = auth?.user?.role === "ADMIN";
      const isApiAuthRoute = pathname.startsWith("/api/auth");
      const isRegisterApi = pathname.startsWith("/api/register");
      const isHealthApi = pathname === "/api/health";
      // Club search is used on the register page, before there is a session.
      const isClubsApi = pathname === "/api/clubs" || pathname.startsWith("/api/clubs/");

      // Scheduled jobs called by the server's cron; they check CRON_SECRET themselves.
      const isCronApi = pathname.startsWith("/api/cron/");

      if (isApiAuthRoute || isRegisterApi || isHealthApi || isClubsApi || isCronApi) {
        return true;
      }

      // Signed-in people go straight to their dashboard; everyone else sees the landing page.
      if (pathname === "/" && isLoggedIn) {
        return Response.redirect(new URL("/dashboard", request.nextUrl));
      }

      if (isLoggedIn && isAuthRoute) {
        return Response.redirect(new URL("/dashboard", request.nextUrl));
      }

      // API callers are fetch() calls, not page loads: answer in JSON so they can tell the session
      // has gone, instead of following a redirect to the login page's HTML.
      if (isApiRoute) {
        if (!isLoggedIn) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        if (isAdminApiRoute && !isAdmin) {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }
        return true;
      }

      if (!isLoggedIn && !isPublicRoute) {
        const loginUrl = new URL("/login", request.nextUrl);
        loginUrl.searchParams.set("callbackUrl", pathname);
        return Response.redirect(loginUrl);
      }

      // First gate only, from the JWT. Admin pages and APIs re-check the role in the database
      // (requireAdmin in src/lib/admin.ts), because the token can be out of date.
      if (isAdminRoute && !isAdmin) {
        return Response.redirect(new URL("/dashboard", request.nextUrl));
      }

      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.memberNumber = user.memberNumber;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as "LEARNER" | "ADMIN";
        session.user.memberNumber = token.memberNumber as string;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
