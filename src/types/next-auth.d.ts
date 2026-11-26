import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role: Role;
    memberNumber: string;
  }

  interface Session {
    user: {
      id: string;
      role: Role;
      memberNumber: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    memberNumber?: string;
  }
}

declare module "@auth/core/adapters" {
  interface AdapterUser {
    memberNumber: string;
    role: Role;
  }
}
