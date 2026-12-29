import { getChunksCollection } from "./mongodb";
import type { FaqCategory, SourceCitation } from "./types";

export const VECTOR_INDEX_NAME = "campusgenie_chunks_vector";
export const DEFAULT_MIN_SCORE = 0.72;
export const VECTOR_TOP_K = 4;

export interface RetrievedChunk {
  chunkKey: string;
  text: string;
  source: string;
  page: number | null;
  category: FaqCategory;
  isSample: boolean;
  score: number;
}

export function getMinRelevanceScore(): number {
  const envValue = process.env.VECTOR_MIN_SCORE;
  if (!envValue) return DEFAULT_MIN_SCORE;
  const parsed = Number(envValue);
  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
    return parsed;
  }
  return DEFAULT_MIN_SCORE;
}

export function isVectorIndexError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const lower = raw.toLowerCase();
  return (
    lower.includes("index not found") ||
    lower.includes("search index") ||
    lower.includes("$vectorsearch") ||
    lower.includes("atlas search") ||
    lower.includes("vectorsearch")
  );
}

export async function searchRelevantChunks(
  queryVector: number[]
): Promise<{
  chunks: RetrievedChunk[];
  totalChunksInCollection: number;
  topScore: number | null;
}> {
  const collection = await getChunksCollection();
  const totalChunksInCollection = await collection.estimatedDocumentCount();

  if (totalChunksInCollection === 0) {
    return { chunks: [], totalChunksInCollection: 0, topScore: null };
  }

  const results = await collection
    .aggregate<RetrievedChunk>([
      {
        $vectorSearch: {
          index: VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(VECTOR_TOP_K * 10, 40),
          limit: VECTOR_TOP_K,
        },
      },
      {
        $project: {
          _id: 0,
          chunkKey: 1,
          text: 1,
          source: 1,
          page: 1,
          category: 1,
          isSample: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ])
    .toArray();

  const minScore = getMinRelevanceScore();
  const topScore = results.length > 0 ? results[0].score : null;
  const relevant = results.filter(
    (item) => typeof item.score === "number" && item.score >= minScore
  );

  return {
    chunks: relevant,
    totalChunksInCollection,
    topScore,
  };
}

export function chunksToSources(chunks: RetrievedChunk[]): SourceCitation[] {
  const seen = new Set<string>();
  const sources: SourceCitation[] = [];

  for (const chunk of chunks) {
    const key = `${chunk.source}:${chunk.page ?? ""}:${chunk.category}:${chunk.chunkKey}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const firstLine = chunk.text.split("\n")[0]?.replace(/^Question:\s*/i, "").trim();
    const rawExcerpt =
      chunk.source === "FAQ" && firstLine && firstLine.length > 0
        ? firstLine
        : chunk.text.replace(/\s+/g, " ").trim();
    const excerpt =
      rawExcerpt.length > 130
        ? `${rawExcerpt.slice(0, 127).trim()}…`
        : rawExcerpt;

    sources.push({
      id: chunk.chunkKey,
      source: chunk.source,
      ...(typeof chunk.page === "number" ? { page: chunk.page } : {}),
      category: chunk.category,
      excerpt,
      isSample: Boolean(chunk.isSample),
    });
  }

  return sources;
}
