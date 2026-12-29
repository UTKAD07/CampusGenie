import { NextResponse } from "next/server";
import faqsData from "@/data/faqs.json";
import { ADMIN_PASSWORD_HEADER, verifyAdminPassword } from "@/lib/admin-auth";
import { EMBEDDING_DIMENSIONS, generateEmbeddingsBatch } from "@/lib/embeddings";
import {
  describeMongoError,
  getChunksCollection,
  getMongoConfigStatus,
} from "@/lib/mongodb";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import type { FaqItem } from "@/lib/types";

export const maxDuration = 60;

export async function POST(request: Request) {
  const limit = checkRateLimit(
    `admin-load-faqs:${getClientIp(request)}`,
    5,
    60_000
  );
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many reload attempts. Please wait a minute and try again." },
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
            "ADMIN_PASSWORD is not set on the server yet. Add it in Settings > Secrets, .env.local, or Vercel Environment Variables first.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Incorrect admin password." },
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
    return NextResponse.json({ error: message }, { status });
  }

  const faqs = faqsData as FaqItem[];
  if (!Array.isArray(faqs) || faqs.length === 0) {
    return NextResponse.json(
      { error: "No FAQ entries found in data/faqs.json." },
      { status: 400 }
    );
  }

  try {
    const collection = await getChunksCollection();
    const passages = faqs.map(
      (faq) => `Question: ${faq.question}\nAnswer: ${faq.answer}`
    );
    const embeddings = await generateEmbeddingsBatch(
      passages,
      "RETRIEVAL_DOCUMENT",
      4
    );
    const validKeys: string[] = [];
    let inserted = 0;
    let updated = 0;
    const now = new Date();

    for (let i = 0; i < faqs.length; i += 1) {
      const faq = faqs[i];
      const chunkKey = `faq:${faq.id}`;
      validKeys.push(chunkKey);

      const result = await collection.updateOne(
        { chunkKey },
        {
          $set: {
            chunkKey,
            text: passages[i],
            source: faq.source || "FAQ",
            page: null,
            category: faq.category,
            embedding: embeddings[i],
            isSample: Boolean(faq.isSample),
            addedAt: now,
          },
        },
        { upsert: true }
      );

      if (result.upsertedCount > 0) {
        inserted += 1;
      } else {
        updated += 1;
      }
    }

    // Remove any old FAQ chunks that were deleted from data/faqs.json
    const cleanup = await collection.deleteMany({
      source: "FAQ",
      chunkKey: { $nin: validKeys },
    });

    return NextResponse.json({
      ok: true,
      total: faqs.length,
      inserted,
      updated,
      removed: cleanup.deletedCount,
      dimensions: EMBEDDING_DIMENSIONS,
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    const lower = raw.toLowerCase();

    if (raw === "GEMINI_API_KEY_MISSING") {
      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY is not set on the server yet. Add it in Settings > Secrets, .env.local, or Vercel Environment Variables.",
        },
        { status: 503 }
      );
    }

    if (lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("quota")) {
      return NextResponse.json(
        {
          error:
            "Gemini hit a temporary rate limit while creating embeddings. Wait a few seconds and run the loader again — existing entries will not duplicate.",
        },
        { status: 429 }
      );
    }

    if (
      lower.includes("api_key_invalid") ||
      lower.includes("permission_denied") ||
      lower.includes("invalid api key")
    ) {
      return NextResponse.json(
        {
          error:
            "Could not authenticate with Gemini to generate embeddings. Check GEMINI_API_KEY in Settings > Secrets, .env.local, or Vercel.",
        },
        { status: 403 }
      );
    }

    if (
      lower.includes("not_found") ||
      lower.includes("invalid embedding")
    ) {
      return NextResponse.json(
        {
          error:
            "Could not generate 768-dimension embeddings with gemini-embedding-001. Check model availability for your API key.",
        },
        { status: 502 }
      );
    }

    console.error("[/api/admin/load-faqs] Failed:", error);
    const mongoErr = describeMongoError(error);
    return NextResponse.json(
      { error: mongoErr.message },
      { status: mongoErr.status }
    );
  }
}
