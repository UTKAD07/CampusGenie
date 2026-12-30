import { NextResponse } from "next/server";
import {
  forbiddenOriginResponse,
  getAuthSessionFromRequest,
  unauthorizedResponse,
  verifySameOriginRequest,
} from "@/lib/auth";
import { SERVER_MESSAGES, normalizeLanguage } from "@/lib/i18n";
import { getMessagesCollection, getMongoConfigStatus } from "@/lib/mongodb";
import { SESSION_HEADER_NAME, normalizeSessionId } from "@/lib/session";

const MAX_HISTORY_MESSAGES = 200;

export async function GET(request: Request) {
  const language = normalizeLanguage(request.headers.get("x-language"));
  const msg = SERVER_MESSAGES[language];

  const authSession = getAuthSessionFromRequest(request);
  if (!authSession) {
    return unauthorizedResponse(msg.authSignInRequiredHistory);
  }

  const sessionId = normalizeSessionId(
    request.headers.get(SESSION_HEADER_NAME)
  );

  if (!sessionId) {
    return NextResponse.json(
      { error: msg.chatSessionInvalid },
      { status: 400 }
    );
  }

  const configStatus = getMongoConfigStatus();
  if (configStatus !== "valid") {
    console.error(`[/api/messages GET] History storage unavailable (${configStatus}).`);
    return NextResponse.json(
      {
        error: msg.chatHistoryReadFailed,
        configured: false,
      },
      { status: 503 }
    );
  }

  try {
    const collection = await getMessagesCollection();
    const docs = await collection
      .find(
        { sessionId: { $eq: sessionId } },
        {
          projection: {
            _id: 1,
            role: 1,
            text: 1,
            sources: 1,
            timestamp: 1,
            variant: 1,
            isSample: 1,
          },
        }
      )
      .sort({ timestamp: 1 })
      .limit(MAX_HISTORY_MESSAGES)
      .toArray();

    const messages = docs.map((doc) => ({
      id: doc._id.toString(),
      role: doc.role,
      text: doc.text,
      sources: Array.isArray(doc.sources) ? doc.sources : [],
      timestamp:
        doc.timestamp instanceof Date
          ? doc.timestamp.toISOString()
          : new Date(doc.timestamp).toISOString(),
      variant: doc.variant ?? "normal",
      isSample: Boolean(doc.isSample),
    }));

    return NextResponse.json({
      messages,
      configured: true,
    });
  } catch (error) {
    console.error("[/api/messages GET] History read failed:", error);
    return NextResponse.json(
      {
        error: msg.chatHistoryReadFailed,
      },
      { status: 503 }
    );
  }
}

export async function DELETE(request: Request) {
  const language = normalizeLanguage(request.headers.get("x-language"));
  const msg = SERVER_MESSAGES[language];

  if (!verifySameOriginRequest(request)) {
    return forbiddenOriginResponse(msg.originInvalid);
  }

  const authSession = getAuthSessionFromRequest(request);
  if (!authSession) {
    return unauthorizedResponse(msg.authSignInRequiredHistory);
  }

  const sessionId = normalizeSessionId(
    request.headers.get(SESSION_HEADER_NAME)
  );

  if (!sessionId) {
    return NextResponse.json(
      { error: msg.chatSessionInvalid },
      { status: 400 }
    );
  }

  if (getMongoConfigStatus() !== "valid") {
    return NextResponse.json({ deletedCount: 0, configured: false });
  }

  try {
    const collection = await getMessagesCollection();
    const result = await collection.deleteMany({
      sessionId: { $eq: sessionId },
    });
    return NextResponse.json({
      deletedCount: result.deletedCount,
      configured: true,
    });
  } catch (error) {
    console.error("[/api/messages DELETE] History delete failed:", error);
    return NextResponse.json(
      { error: msg.chatHistoryDeleteFailed },
      { status: 503 }
    );
  }
}
