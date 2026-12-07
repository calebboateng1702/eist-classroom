import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Read-only session check: it never refreshes lastActivityAt, so a background
// poll cannot keep an idle session alive.
export async function GET() {
  const noStore = { "Cache-Control": "private, no-store" };

  try {
    const current = await auth.api.getSession({ headers: await headers() });
    if (!current) {
      return NextResponse.json({ active: false }, { status: 401, headers: noStore });
    }

    const row = await prisma.session.findFirst({
      where: { id: current.session.id, userId: current.user.id },
      select: { expiresAt: true },
    });

    if (!row || row.expiresAt <= new Date()) {
      return NextResponse.json({ active: false }, { status: 401, headers: noStore });
    }

    return NextResponse.json({ active: true }, { headers: noStore });
  } catch {
    // A transient failure must not sign anyone out.
    return NextResponse.json({ active: true, degraded: true }, { status: 200, headers: noStore });
  }
}

