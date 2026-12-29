import type { SourceCitation } from "@/lib/types";

interface SourceListProps {
  sources: SourceCitation[];
}

export function SourceList({ sources }: SourceListProps) {
  if (!sources.length) return null;

  return (
    <div className="mt-4 border-t border-white/10 pt-3">
      <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[#8d8d95]">
        Sources
      </div>
      <ul className="divide-y divide-white/[0.07]">
        {sources.map((src) => (
          <li
            key={src.id}
            className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-[#e5e5ea]">
                <span className="font-medium break-all sm:break-normal">{src.source}</span>
                {typeof src.page === "number" && (
                  <>
                    <span className="text-white/25" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#9a9a9a] tabular-nums">Page {src.page}</span>
                  </>
                )}
                <span className="text-white/25" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#9a9a9a]">{src.category}</span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#8d8d95] leading-relaxed">
                {src.excerpt}
              </p>
            </div>
            {src.isSample && (
              <span className="sample-tag self-start sm:self-center shrink-0">Sample</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
