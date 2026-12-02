import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { getCourseForumAccess } from "@/lib/course-forum-access";
import {
  getRecentCourseChatMessages,
  markCourseForumRead,
} from "@/lib/course-forum-data";

type RouteContext = { params: Promise<{ offeringId: string }> };

function unavailable() {
  return NextResponse.json(
    { error: "This course chat is unavailable." },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(_request: Request, { params }: RouteContext) {
  const actor = await getCurrentUser();
  if (!actor) {
    return NextResponse.json(
      { error: "Sign in to view course chat." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { offeringId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offeringId)) {
    return unavailable();
  }
  const access = await getCourseForumAccess(actor, offeringId);
  if (!access) return unavailable();

  const messages = await getRecentCourseChatMessages(offeringId);
  await markCourseForumRead(actor.id, offeringId, messages);
  return NextResponse.json(
    messages.map((message) => ({
      ...message,
      createdAt: message.createdAt.toISOString(),
    })),
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
