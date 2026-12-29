import { NextResponse } from "next/server";
import { extractText } from "unpdf";
import { ADMIN_PASSWORD_HEADER, verifyAdminPassword } from "@/lib/admin-auth";
import { EMBEDDING_DIMENSIONS, generateEmbeddingsBatch } from "@/lib/embeddings";
import { getGeminiClient } from "@/lib/gemini";
import {
  describeMongoError,
  getChunksCollection,
  getMongoConfigStatus,
  type StoredChunkDoc,
} from "@/lib/mongodb";
import {
  MAX_CHUNKS_PER_DOCUMENT,
  MAX_PDF_BYTES,
  isPdfMagicHeader,
  sanitizePdfFilename,
  splitPageIntoChunks,
} from "@/lib/pdf-chunks";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { FAQ_CATEGORIES } from "@/lib/sample-data";
import type { FaqCategory } from "@/lib/types";

export const maxDuration = 60;

function parseCategory(value: FormDataEntryValue | null): FaqCategory {
  if (typeof value === "string") {
    const match = FAQ_CATEGORIES.find(
      (cat) => cat.toLowerCase() === value.trim().toLowerCase()
    );
    if (match) return match;
  }
  return "Academics";
}

export async function POST(request: Request) {
  const limit = checkRateLimit(
    `admin-upload:${getClientIp(request)}`,
    10,
    60_000
  );
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many upload attempts. Please wait a minute and try again.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  // 1. Server-side admin password check
  const suppliedPassword = request.headers.get(ADMIN_PASSWORD_HEADER);
  const auth = verifyAdminPassword(suppliedPassword);
  if (!auth.ok) {
    if (auth.reason === "not_configured") {
      return NextResponse.json(
        {
          error:
            "ADMIN_PASSWORD is not set on the server yet. Add it in Settings > Secrets, .env.local, or Vercel Environment Variables.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Incorrect admin password." },
      { status: 401 }
    );
  }

  // 2. Ensure Gemini and MongoDB are configured before processing the file
  if (!getGeminiClient()) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY is not set on the server yet. Add it in Settings > Secrets, .env.local, or Vercel Environment Variables.",
      },
      { status: 503 }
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

  // 3. Parse multipart form data
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Could not read the uploaded form data. Send a PDF file using multipart/form-data." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: "Please choose a PDF file to upload." },
      { status: 400 }
    );
  }

  if (fileEntry.size === 0) {
    return NextResponse.json(
      { error: "The selected file is empty." },
      { status: 400 }
    );
  }

  if (fileEntry.size > MAX_PDF_BYTES) {
    return NextResponse.json(
      {
        error:
          "This file is larger than 4 MB. Please compress it or split it into smaller PDFs under 4 MB.",
      },
      { status: 413 }
    );
  }

  const safeFilename = sanitizePdfFilename(fileEntry.name);
  const hasPdfExtension = fileEntry.name.toLowerCase().endsWith(".pdf");
  const hasAllowedMime =
    fileEntry.type === "" ||
    fileEntry.type === "application/pdf" ||
    fileEntry.type === "application/octet-stream";

  if (!hasPdfExtension || !hasAllowedMime) {
    return NextResponse.json(
      { error: "Only PDF files (.pdf) are accepted." },
      { status: 400 }
    );
  }

  const category = parseCategory(formData.get("category"));
  const bytes = new Uint8Array(await fileEntry.arrayBuffer());

  if (!isPdfMagicHeader(bytes)) {
    return NextResponse.json(
      {
        error:
          "This file is not a valid PDF document (missing PDF header). Upload a real text-based PDF.",
      },
      { status: 400 }
    );
  }

  // 4. Extract text page by page with unpdf
  let totalPages = 0;
  let pages: string[] = [];
  try {
    const extracted = await extractText(bytes, { mergePages: false });
    totalPages = extracted.totalPages;
    pages = Array.isArray(extracted.text) ? extracted.text : [extracted.text];
  } catch (err) {
    console.error("[/api/admin/upload] unpdf extraction failed:", err);
    return NextResponse.json(
      {
        error:
          "Could not read text from this PDF. Make sure it is not password-protected or corrupted.",
      },
      { status: 400 }
    );
  }

  // 5. Split each page into chunks while keeping the 1-based page number
  const pendingChunks: Array<{
    chunkKey: string;
    page: number;
    text: string;
  }> = [];
  let pagesWithText = 0;

  pages.forEach((pageText, index) => {
    const pageNumber = index + 1;
    const chunks = splitPageIntoChunks(pageText ?? "");
    if (chunks.length > 0) {
      pagesWithText += 1;
    }
    chunks.forEach((chunkText, chunkIndex) => {
      pendingChunks.push({
        chunkKey: `pdf:${safeFilename}:p${pageNumber}:c${chunkIndex}`,
        page: pageNumber,
        text: chunkText,
      });
    });
  });

  if (pendingChunks.length === 0) {
    return NextResponse.json(
      {
        error:
          "No selectable text was found in this PDF. Scanned image PDFs are not supported — please upload a text-based PDF.",
      },
      { status: 400 }
    );
  }

  if (pendingChunks.length > MAX_CHUNKS_PER_DOCUMENT) {
    return NextResponse.json(
      {
        error: `This PDF produced ${pendingChunks.length} text chunks, which exceeds the ${MAX_CHUNKS_PER_DOCUMENT}-chunk safety limit per upload. Split it into smaller PDFs and try again.`,
      },
      { status: 400 }
    );
  }

  // 6. Generate embeddings for ALL new chunks before replacing old chunks
  //    (so a rate limit or failure never wipes out a previously uploaded copy)
  const docsToInsert: StoredChunkDoc[] = [];
  const uploadedAt = new Date();

  try {
    const embeddings = await generateEmbeddingsBatch(
      pendingChunks.map((chunk) => chunk.text),
      "RETRIEVAL_DOCUMENT",
      4
    );

    pendingChunks.forEach((chunk, idx) => {
      docsToInsert.push({
        chunkKey: chunk.chunkKey,
        text: chunk.text,
        source: safeFilename,
        page: chunk.page,
        category,
        embedding: embeddings[idx],
        isSample: false,
        addedAt: uploadedAt,
      });
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    const lower = raw.toLowerCase();

    if (
      lower.includes("429") ||
      lower.includes("resource_exhausted") ||
      lower.includes("quota")
    ) {
      return NextResponse.json(
        {
          error:
            "Gemini hit a temporary rate limit while creating embeddings. Wait a few seconds and try uploading again. Any previous version of this PDF was kept.",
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
            "Could not authenticate with Gemini to embed this PDF. Check GEMINI_API_KEY in Settings > Secrets, .env.local, or Vercel.",
        },
        { status: 403 }
      );
    }

    console.error("[/api/admin/upload] Embedding failed:", error);
    return NextResponse.json(
      {
        error:
          "Failed to create embeddings for this PDF. Any previous copy in MongoDB was kept.",
      },
      { status: 502 }
    );
  }

  // 7. Upsert new chunks safely first, then delete only obsolete chunks for this filename
  //    so re-uploading never creates a gap where the document temporarily disappears.
  try {
    const collection = await getChunksCollection();
    const newKeys = docsToInsert.map((doc) => doc.chunkKey);

    const existingCount = await collection.countDocuments({
      source: { $eq: safeFilename },
    });

    await collection.bulkWrite(
      docsToInsert.map((doc) => ({
        updateOne: {
          filter: { chunkKey: doc.chunkKey },
          update: { $set: doc },
          upsert: true,
        },
      })),
      { ordered: false }
    );

    await collection.deleteMany({
      source: { $eq: safeFilename },
      chunkKey: { $nin: newKeys },
    });

    return NextResponse.json({
      ok: true,
      filename: safeFilename,
      category,
      totalPages,
      pagesWithText,
      chunksSaved: docsToInsert.length,
      replacedChunks: existingCount,
      dimensions: EMBEDDING_DIMENSIONS,
    });
  } catch (error) {
    console.error("[/api/admin/upload] MongoDB save failed:", error);
    const { status, message } = describeMongoError(error);
    return NextResponse.json({ error: message }, { status });
  }
}
