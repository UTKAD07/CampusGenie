import { NextResponse } from "next/server";
import { ADMIN_PASSWORD_HEADER, verifyAdminPassword } from "@/lib/admin-auth";
import {
  describeMongoError,
  getChunksCollection,
  getMongoConfigStatus,
} from "@/lib/mongodb";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

interface DocumentSummaryRow {
  source: string;
  category: string;
  chunkCount: number;
  pages: Array<number | null>;
  isSample: boolean;
  addedAt: Date;
}

export async function GET(request: Request) {
  const limit = checkRateLimit(
    `admin-docs:${getClientIp(request)}`,
    30,
    60_000
  );
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment and try again.", documents: [] },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const suppliedPassword = request.headers.get(ADMIN_PASSWORD_HEADER);
  const auth = verifyAdminPassword(suppliedPassword);
  if (!auth.ok) {
    if (auth.reason === "not_configured") {
      return NextResponse.json(
        {
          error:
            "ADMIN_PASSWORD is not set on the server yet. Add it in Settings > Secrets, .env.local, or Vercel Environment Variables.",
          documents: [],
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Incorrect admin password.", documents: [] },
      { status: 401 }
    );
  }

  const mongoStatus = getMongoConfigStatus();
  if (mongoStatus !== "valid") {
    const { status, message } = describeMongoError(
      new Error(
        mongoStatus === "missing"
          ? "MONGODB_URI_MISSING"
          : "MONGODB_URI_INVALID_SCHEME"
      )
    );
    return NextResponse.json({ error: message, documents: [] }, { status });
  }

  try {
    const collection = await getChunksCollection();
    const rows = await collection
      .aggregate<DocumentSummaryRow>([
        {
          $group: {
            _id: "$source",
            category: { $first: "$category" },
            chunkCount: { $sum: 1 },
            pages: { $addToSet: "$page" },
            isSample: { $first: "$isSample" },
            addedAt: { $max: "$addedAt" },
          },
        },
        {
          $project: {
            _id: 0,
            source: "$_id",
            category: 1,
            chunkCount: 1,
            pages: 1,
            isSample: 1,
            addedAt: 1,
          },
        },
        { $sort: { addedAt: -1 } },
      ])
      .toArray();

    const documents = rows.map((row) => {
      const numericPages = row.pages.filter(
        (p): p is number => typeof p === "number"
      );
      return {
        source: row.source,
        category: row.category,
        chunkCount: row.chunkCount,
        pageCount: numericPages.length > 0 ? Math.max(...numericPages) : null,
        isSample: Boolean(row.isSample),
        addedAt:
          row.addedAt instanceof Date
            ? row.addedAt.toISOString().slice(0, 10)
            : new Date(row.addedAt).toISOString().slice(0, 10),
      };
    });

    return NextResponse.json({ documents });
  } catch (error) {
    console.error("[/api/admin/documents] MongoDB read failed:", error);
    const { status, message } = describeMongoError(error);
    return NextResponse.json({ error: message, documents: [] }, { status });
  }
}
