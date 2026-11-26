import { NextResponse } from "next/server";
import { z } from "zod";

import {
  DEMOTION_BLOCK_MESSAGES,
  demotionBlock,
  isAdminEmail,
  parseAdminEmails,
  requireAdmin,
  roleChangeBlock,
} from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit, roleChangeSummary } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const userSelect = {
  id: true,
  name: true,
  email: true,
  memberNumber: true,
  clubNumber: true,
  district: true,
  officerRole: true,
  termLabel: true,
  role: true,
  createdAt: true,
} as const;

type SelectedUser = Awaited<ReturnType<typeof findUsers>>[number];

function findUsers() {
  return prisma.user.findMany({ orderBy: { name: "asc" }, select: userSelect });
}

/** Adds what the users panel needs to explain the role control. */
function describeUser(user: SelectedUser, adminCount: number, adminEmails: string[]) {
  const listedInAdminEmails = isAdminEmail(user.email, adminEmails);
  const block = demotionBlock({ role: user.role, listedInAdminEmails, adminCount });
  return {
    ...user,
    listedInAdminEmails,
    demotionBlock: block,
    demotionBlockMessage: block ? DEMOTION_BLOCK_MESSAGES[block] : null,
  };
}

export async function GET() {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const users = await findUsers();
  const adminCount = users.filter((user) => user.role === "ADMIN").length;
  const adminEmails = parseAdminEmails();

  return NextResponse.json(users.map((user) => describeUser(user, adminCount, adminEmails)));
}

const roleChangeSchema = z.object({
  userId: z.string().min(1, "userId is required"),
  role: z.enum(["LEARNER", "ADMIN"], "Role must be LEARNER or ADMIN"),
});

export async function PATCH(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { userId, role } = roleChangeSchema.parse(body);
    const adminEmails = parseAdminEmails();

    // Count and update together so two admins demoting each other can't both get through.
    const result = await prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({ where: { id: userId }, select: userSelect });
        if (!target) return { status: 404 as const };

        const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
        const block = roleChangeBlock(
          {
            role: target.role,
            listedInAdminEmails: isAdminEmail(target.email, adminEmails),
            adminCount,
          },
          role,
        );
        if (block) return { status: 409 as const, block };

        const actor = await findActor(tx, admin.id);
        if (!actor) return { status: 403 as const };

        const user = await tx.user.update({
          where: { id: userId },
          data: { role },
          select: userSelect,
        });
        if (target.role !== role) {
          await recordAudit(tx, {
            actor,
            action: AUDIT_ACTIONS.userRole,
            targetUserId: target.id,
            summary: roleChangeSummary({ user: target, from: target.role, to: role }),
          });
        }
        const newAdminCount = await tx.user.count({ where: { role: "ADMIN" } });
        return { status: 200 as const, user, adminCount: newAdminCount };
      },
      { isolationLevel: "Serializable" },
    );

    if (result.status === 403) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (result.status === 404) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    if (result.status === 409) {
      return NextResponse.json({ error: DEMOTION_BLOCK_MESSAGES[result.block] }, { status: 409 });
    }

    return NextResponse.json(describeUser(result.user, result.adminCount, adminEmails));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid role data" },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Unable to update user" }, { status: 500 });
  }
}
