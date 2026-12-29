import { NextResponse } from "next/server";
import {
  describeMongoError,
  getMessagesCollection,
  getMongoConfigStatus,
} from "@/lib/mongodb";
import { SESSION_HEADER_NAME, normalizeSessionId } from "@/lib/session";

const MAX_HISTORY_MESSAGES = 200;

export async function GET(request: Request) {
  const sessionId = normalizeSessionId(
    request.headers.get(SESSION_HEADER_NAME)
  );

  if (!sessionId) {
    return NextResponse.json(
      { error: "A valid browser session ID is required to load chat history." },
      { status: 400 }
    );
  }

  const configStatus = getMongoConfigStatus();
  if (configStatus !== "valid") {
    const { status, message } = describeMongoError(
      new Error(
        configStatus === "missing"
          ? "MONGODB_URI_MISSING"
          : "MONGODB_URI_INVALID_SCHEME"
      )
    );
    return NextResponse.json(
      {
        error: message,
        configured: false,
      },
      { status }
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
    console.error("[/api/messages GET] MongoDB read failed:", error);
    const { status, message } = describeMongoError(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request) {
  const sessionId = normalizeSessionId(
    request.headers.get(SESSION_HEADER_NAME)
  );

  if (!sessionId) {
    return NextResponse.json(
      { error: "A valid browser session ID is required." },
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
    console.error("[/api/messages DELETE] MongoDB delete failed:", error);
    const { status, message } = describeMongoError(error);
    return NextResponse.json({ error: message }, { status });
  }
}
