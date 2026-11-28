// The full Auth.js setup (src/lib/auth.ts), not the database-free src/lib/auth.config.ts: the
// proxy runs on Node in Next.js 16, and its jwt callback re-checks the session's user at least
// once a minute, so a deleted account's session ends and its cookie is cleared here (backlog
// 8.5). Pages can't clear cookies, so the check has to run in the proxy.
import { auth } from "@/lib/auth";

export default auth;

export const config = {
  // Paths containing a dot skip the proxy. Two routes rely on that and check access themselves:
  // /uploads/<name> (files) and /api/admin/uploads/file.upload. The second matters: when the
  // proxy runs, Next buffers the request body and cuts it at 10 MB, which would break video
  // uploads. Keep both outside the matcher if you change it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
