import NextAuth from "next-auth";

import { authConfig } from "@/lib/auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Paths containing a dot skip the proxy. Two routes rely on that and check access themselves:
  // /uploads/<name> (files) and /api/admin/uploads/file.upload. The second matters: when the
  // proxy runs, Next buffers the request body and cuts it at 10 MB, which would break video
  // uploads. Keep both outside the matcher if you change it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
