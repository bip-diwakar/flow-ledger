import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getIronSession, type SessionOptions } from "iron-session";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";

export type SessionData = {
  userId?: string;
  name?: string;
  email?: string;
};

function sessionOptions(): SessionOptions {
  const password = process.env.SESSION_PASSWORD;
  if (!password || password.length < 32) {
    throw new Error("SESSION_PASSWORD must be at least 32 characters.");
  }
  return {
    password,
    cookieName: "flow-ledger-session",
    cookieOptions: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "lax",
    },
  };
}

export const readSession = cache(async () => {
  await connection();
  return getIronSession<SessionData>(await cookies(), sessionOptions());
});

export async function requireUser() {
  const session = await readSession();
  if (!session.userId) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) {
    session.destroy();
    await session.save();
    redirect("/login");
  }
  return user;
}
