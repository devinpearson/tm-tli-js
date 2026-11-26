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
      const isPublicRoute = pathname === "/" || isAuthRoute;
      const isAdminRoute = pathname.startsWith("/admin");
      const isApiAuthRoute = pathname.startsWith("/api/auth");
      const isRegisterApi = pathname.startsWith("/api/register");
      const isHealthApi = pathname === "/api/health";

      if (isApiAuthRoute || isRegisterApi || isHealthApi) {
        return true;
      }

      if (pathname === "/") {
        return Response.redirect(new URL(isLoggedIn ? "/dashboard" : "/login", request.nextUrl));
      }

      if (isLoggedIn && isAuthRoute) {
        return Response.redirect(new URL("/dashboard", request.nextUrl));
      }

      if (!isLoggedIn && !isPublicRoute) {
        const loginUrl = new URL("/login", request.nextUrl);
        loginUrl.searchParams.set("callbackUrl", pathname);
        return Response.redirect(loginUrl);
      }

      if (isAdminRoute && auth?.user?.role !== "ADMIN") {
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
