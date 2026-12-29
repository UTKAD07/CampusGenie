import { NextResponse } from "next/server";
import { generateEmbedding } from "@/lib/embeddings";
import { CHAT_MODEL, getGeminiClient } from "@/lib/gemini";
import {
  describeMongoError,
  getMessagesCollection,
  getMongoConfigStatus,
} from "@/lib/mongodb";
import { UNKNOWN_ANSWER } from "@/lib/sample-data";
import {
  MAX_QUESTION_LENGTH,
  buildSystemInstruction,
} from "@/lib/sample-knowledge";
import { SESSION_HEADER_NAME, normalizeSessionId } from "@/lib/session";
import type { Persona, SourceCitation } from "@/lib/types";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  VECTOR_INDEX_NAME,
  chunksToSources,
  isVectorIndexError,
  searchRelevantChunks,
} from "@/lib/vector-search";

interface ChatRequestBody {
  question?: unknown;
  persona?: unknown;
  sessionId?: unknown;
}

function getGeminiErrorResponse(error: unknown): {
  httpStatus: number;
  message: string;
} {
  const rawMessage =
    error instanceof Error ? error.message : String(error ?? "");
  const statusFromError =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined;

  const lower = rawMessage.toLowerCase();

  if (
    statusFromError === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota")
  ) {
    return {
      httpStatus: 429,
      message:
        "The assistant has hit its temporary request limit. Please wait a few seconds and click Retry.",
    };
  }

  if (
    statusFromError === 401 ||
    statusFromError === 403 ||
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("invalid api key")
  ) {
    return {
      httpStatus: 403,
      message:
        "CampusGenie could not connect to the assistant right now. Please contact the college admin.",
    };
  }

  if (
    statusFromError === 404 ||
    lower.includes("not_found") ||
    lower.includes("not found")
  ) {
    return {
      httpStatus: 502,
      message: `The configured model (${CHAT_MODEL}) is not available for this API key. Check your model access and try again.`,
    };
  }

  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("fetch failed") ||
    lower.includes("network")
  ) {
    return {
      httpStatus: 504,
      message:
        "Could not reach Gemini right now because of a network or timeout issue. Please click Retry.",
    };
  }

  return {
    httpStatus: 502,
    message:
      "CampusGenie could not get an answer right now. Please wait a moment and click Retry.",
  };
}

async function saveTurn(
  sessionId: string,
  question: string,
  answer: string,
  sources: SourceCitation[],
  isUnknown: boolean,
  isSample: boolean,
  userTimestamp: Date
): Promise<{ saved: boolean; saveError?: string }> {
  try {
    const collection = await getMessagesCollection();
    const assistantTimestamp = new Date(
      Math.max(Date.now(), userTimestamp.getTime() + 1)
    );
    await collection.insertMany([
      {
        sessionId,
        role: "user",
        text: question,
        sources: [],
        timestamp: userTimestamp,
        variant: "normal",
        isSample: false,
      },
      {
        sessionId,
        role: "assistant",
        text: answer,
        sources,
        timestamp: assistantTimestamp,
        variant: isUnknown ? "unknown" : "normal",
        isSample,
      },
    ]);
    return { saved: true };
  } catch (dbError) {
    console.error("[/api/chat] MongoDB save failed:", dbError);
    return { saved: false, saveError: describeMongoError(dbError).message };
  }
}

export async function POST(request: Request) {
  const ipLimit = checkRateLimit(`chat-ip:${getClientIp(request)}`, 20, 60_000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error:
          "You are sending questions too quickly. Please wait a few seconds and click Retry.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(ipLimit.retryAfterSeconds) },
      }
    );
  }

  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Please send a valid JSON request with your question." },
      { status: 400 }
    );
  }

  const question =
    typeof body.question === "string" ? body.question.trim() : "";

  if (!question) {
    return NextResponse.json(
      { error: "Please type a question before sending." },
      { status: 400 }
    );
  }

  if (question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json(
      {
        error: `Your question is too long. Please keep it under ${MAX_QUESTION_LENGTH} characters.`,
      },
      { status: 400 }
    );
  }

  const rawSessionHeader = request.headers.get(SESSION_HEADER_NAME);
  const sessionId = normalizeSessionId(rawSessionHeader ?? body.sessionId);
  if (!sessionId) {
    return NextResponse.json(
      { error: "A valid browser session ID is required." },
      { status: 400 }
    );
  }

  const persona: Persona = body.persona === "faculty" ? "faculty" : "student";

  const ai = getGeminiClient();
  if (!ai) {
    return NextResponse.json(
      {
        error:
          "CampusGenie is not configured yet. Please try again later or ask the college admin.",
      },
      { status: 503 }
    );
  }

  const mongoStatus = getMongoConfigStatus();
  if (mongoStatus !== "valid") {
    return NextResponse.json(
      {
        error:
          "Campus information is temporarily unavailable right now. Please try again later.",
      },
      { status: 503 }
    );
  }

  const userTimestamp = new Date();

  // Step 1: Turn the question into a 768-dim embedding
  let queryVector: number[];
  try {
    queryVector = await generateEmbedding(question, "RETRIEVAL_QUERY");
  } catch (error) {
    console.error("[/api/chat] Embedding failed:", error);
    const { httpStatus, message } = getGeminiErrorResponse(error);
    return NextResponse.json({ error: message }, { status: httpStatus });
  }

  // Step 2: Search MongoDB Atlas chunks collection with $vectorSearch
  let retrieved;
  try {
    retrieved = await searchRelevantChunks(queryVector);
  } catch (error) {
    console.error("[/api/chat] Vector search failed:", error);
    if (isVectorIndexError(error)) {
      console.error(`[/api/chat] Vector index "${VECTOR_INDEX_NAME}" missing or not ready.`);
      return NextResponse.json(
        {
          error:
            "Campus search is not ready yet. Please try again later or contact the college admin.",
        },
        { status: 503 }
      );
    }
    const { status } = describeMongoError(error);
    return NextResponse.json(
      {
        error:
          "Could not search campus information right now. Please try again in a moment.",
      },
      { status }
    );
  }

  if (retrieved.totalChunksInCollection === 0) {
    return NextResponse.json(
      {
        error:
          "No campus information has been loaded yet. Please ask your college admin to upload campus documents and try again.",
      },
      { status: 503 }
    );
  }

  // Log top relevance score on server only to help tune VECTOR_MIN_SCORE if needed
  console.info(
    `[/api/chat] vectorSearch topScore=${retrieved.topScore?.toFixed(4) ?? "none"} matched=${retrieved.chunks.length}`
  );

  // Step 3: If nothing is relevant enough, skip Gemini and reply honestly with no source
  if (retrieved.chunks.length === 0) {
    const saveResult = await saveTurn(
      sessionId,
      question,
      UNKNOWN_ANSWER,
      [],
      true,
      true,
      userTimestamp
    );

    return NextResponse.json({
      answer: UNKNOWN_ANSWER,
      isUnknown: true,
      sources: [],
      isSample: true,
      ...saveResult,
    });
  }

  // Step 4: Ask Gemini strictly using the retrieved chunks
  try {
    const interaction = await ai.interactions.create({
      model: CHAT_MODEL,
      system_instruction: buildSystemInstruction(persona, retrieved.chunks),
      input: question,
      store: false,
    });

    const rawAnswer = interaction.output_text?.trim();
    if (!rawAnswer) {
      return NextResponse.json(
        {
          error:
            "Gemini returned an empty response. Please try rephrasing or click Retry.",
        },
        { status: 502 }
      );
    }

    const isUnknown = rawAnswer
      .toLowerCase()
      .includes(UNKNOWN_ANSWER.toLowerCase().replace(/\.$/, ""));
    const finalAnswer = isUnknown ? UNKNOWN_ANSWER : rawAnswer;
    const sources = isUnknown ? [] : chunksToSources(retrieved.chunks);
    const isSample = retrieved.chunks.some((c) => c.isSample);

    const saveResult = await saveTurn(
      sessionId,
      question,
      finalAnswer,
      sources,
      isUnknown,
      isSample,
      userTimestamp
    );

    return NextResponse.json({
      answer: finalAnswer,
      isUnknown,
      sources,
      isSample,
      ...saveResult,
    });
  } catch (error) {
    console.error("[/api/chat] Gemini request failed:", error);
    const { httpStatus, message } = getGeminiErrorResponse(error);
    return NextResponse.json({ error: message }, { status: httpStatus });
  }
}
