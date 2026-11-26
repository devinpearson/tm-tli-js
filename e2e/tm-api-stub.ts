/**
 * A stand-in for the Toastmasters reports API (TM_API_URL, src/lib/clubs.ts) for the e2e tests:
 * the two endpoints the club picker and registration use, with a fixed list of clubs.
 * playwright.config.ts starts it as a second webServer.
 */
import { CLUBS } from "./helpers/clubs";

const port = Number(process.env.E2E_TM_API_PORT ?? 3199);

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function clubInfo(club: (typeof CLUBS)[number]) {
  return {
    club_number: club.clubNumber,
    club_name: club.clubName,
    district: club.district,
    division: club.division,
    area: club.area,
  };
}

Bun.serve({
  hostname: "127.0.0.1",
  port,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname === "/api/club/search") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const data = CLUBS.filter((club) => club.clubName.toLowerCase().includes(q)).map((club) => ({
        ...clubInfo(club),
        club_status: "Active",
      }));
      return json({ success: true, data });
    }
    const match = url.pathname.match(/^\/api\/club\/(\d+)$/);
    if (match) {
      const club = CLUBS.find((item) => item.clubNumber === match[1].replace(/^0+/, ""));
      if (!club) return json({ success: false, error: "Not found" }, 404);
      return json({
        success: true,
        data: { club_info: clubInfo(club), status: { status: "Active" } },
      });
    }
    return json({ success: false, error: "Not found" }, 404);
  },
});

console.log(`[e2e] Toastmasters API stub on http://127.0.0.1:${port}`);
