import { describe, expect, test } from "bun:test";

import { GET as leaderNotes } from "@/app/api/leader/clubs/notes/route";
import {
  DELETE as deleteVisit,
  POST as recordVisit,
  PATCH as updateVisit,
} from "@/app/api/leader/clubs/visits/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import type { ListedClub } from "@/lib/clubs";
import { localDateKey } from "@/lib/training-rounds";

import {
  createAdmin,
  createUser,
  dayFromToday,
  jsonRequest,
  prisma,
  request,
  signIn,
  testState,
} from "./helpers";

function listed(clubNumber: string, clubName: string, area: string): ListedClub {
  return {
    clubNumber,
    clubName,
    district: "74",
    division: "C",
    area,
    status: "Active",
    officersTrained: { round1: 0, round2: 0 },
    fiscalYear: null,
  };
}

/** Area C02 with Pinelands Club (2001) and Area C03 with The Grove (3001). */
async function setUp() {
  const round = await prisma.trainingRound.create({
    data: { name: "Round 2", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  testState.clubList = async () => [
    listed("2001", "Pinelands Club", "02"),
    listed("3001", "The Grove", "03"),
  ];
  const director = await createUser({ name: "Ayesha Khan" });
  await prisma.leaderScope.create({
    data: { userId: director.id, level: "AREA", district: "74", division: "C", area: "02" },
  });
  return { round, director };
}

const today = () => localDateKey(new Date(), "UTC");

async function json(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("/api/leader/clubs/visits", () => {
  test("an Area Director records a visit; it shows in the club's history and the audit log", async () => {
    const { round, director } = await setUp();
    signIn(director);

    const saved = await json(
      await recordVisit(
        jsonRequest("/api/leader/clubs/visits", {
          clubNumber: "002001",
          roundId: round.id,
          visitedOn: today(),
          note: "President new, VPE unreachable",
        }),
      ),
    );
    expect(saved.status).toBe(201);
    const visit = await prisma.clubVisit.findUniqueOrThrow({ where: { id: saved.body.id } });
    expect(visit).toMatchObject({
      clubNumber: "2001",
      reportSent: false,
      note: "President new, VPE unreachable",
      authorId: director.id,
      authorName: "Ayesha Khan",
    });

    const history = await json(
      await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=2001&roundId=${round.id}`)),
    );
    expect(history.body.entries).toMatchObject([
      {
        kind: "visit",
        id: visit.id,
        detail: "President new, VPE unreachable",
        reportSent: false,
        canDelete: true,
        author: "Ayesha K.",
      },
    ]);
    expect(history.body.entries[0].text).toStartWith("Club visit on ");

    expect(
      (
        await updateVisit(
          jsonRequest(
            "/api/leader/clubs/visits",
            { id: visit.id, roundId: round.id, reportSent: true },
            "PATCH",
          ),
        )
      ).status,
    ).toBe(200);
    expect((await prisma.clubVisit.findUniqueOrThrow({ where: { id: visit.id } })).reportSent).toBe(
      true,
    );

    expect(
      (
        await deleteVisit(
          jsonRequest("/api/leader/clubs/visits", { id: visit.id, roundId: round.id }, "DELETE"),
        )
      ).status,
    ).toBe(200);
    expect(await prisma.clubVisit.count()).toBe(0);

    const actions = (
      await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" }, select: { action: true } })
    ).map((entry) => entry.action);
    expect(actions).toEqual([
      AUDIT_ACTIONS.clubVisitAdd,
      AUDIT_ACTIONS.clubVisitUpdate,
      AUDIT_ACTIONS.clubVisitDelete,
    ]);
  });

  test("clubs outside the scope get 404, learners 403, bad days 400", async () => {
    const { round, director } = await setUp();
    signIn(director);
    for (const clubNumber of ["3001", "9999"]) {
      const response = await recordVisit(
        jsonRequest("/api/leader/clubs/visits", {
          clubNumber,
          roundId: round.id,
          visitedOn: today(),
        }),
      );
      expect(response.status).toBe(404);
    }
    const tomorrow = localDateKey(new Date(Date.now() + 86_400_000), "UTC");
    const future = await json(
      await recordVisit(
        jsonRequest("/api/leader/clubs/visits", {
          clubNumber: "2001",
          roundId: round.id,
          visitedOn: tomorrow,
        }),
      ),
    );
    expect(future).toEqual({ status: 400, body: { error: "The visit can't be in the future." } });

    signIn(await createUser({ clubNumber: "2001", officerRole: "Club President" }));
    expect(
      (
        await recordVisit(
          jsonRequest("/api/leader/clubs/visits", {
            clubNumber: "2001",
            roundId: round.id,
            visitedOn: today(),
          }),
        )
      ).status,
    ).toBe(403);
    expect(await prisma.clubVisit.count()).toBe(0);
  });

  test("only the author or an admin may change a visit", async () => {
    const { round, director } = await setUp();
    signIn(director);
    const saved = await json(
      await recordVisit(
        jsonRequest("/api/leader/clubs/visits", {
          clubNumber: "2001",
          roundId: round.id,
          visitedOn: today(),
        }),
      ),
    );

    const other = await createUser({ name: "Second Director" });
    await prisma.leaderScope.create({
      data: { userId: other.id, level: "DIVISION", district: "74", division: "C" },
    });
    signIn(other);
    const refused = await updateVisit(
      jsonRequest(
        "/api/leader/clubs/visits",
        { id: saved.body.id, roundId: round.id, reportSent: true },
        "PATCH",
      ),
    );
    expect(refused.status).toBe(403);
    const history = await json(
      await leaderNotes(request(`/api/leader/clubs/notes?clubNumber=2001&roundId=${round.id}`)),
    );
    expect(history.body.entries[0]).toMatchObject({ kind: "visit", canDelete: false });

    const admin = await createAdmin();
    await prisma.leaderScope.create({
      data: { userId: admin.id, level: "DISTRICT", district: "74" },
    });
    signIn(admin);
    expect(
      (
        await deleteVisit(
          jsonRequest(
            "/api/leader/clubs/visits",
            { id: saved.body.id, roundId: round.id },
            "DELETE",
          ),
        )
      ).status,
    ).toBe(200);
  });
});
