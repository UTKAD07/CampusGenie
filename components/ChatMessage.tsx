"use client";

import type { ChatMessageItem } from "@/lib/types";
import { SourceList } from "./SourceList";

interface ChatMessageProps {
  message: ChatMessageItem;
  onRetry?: (promptText: string) => void;
}

export function ChatMessage({ message, onRetry }: ChatMessageProps) {
  if (message.role === "user") {
    return (
      <div className="cg-enter flex justify-end">
        <div className="max-w-[85%] sm:max-w-[72%]">
          <div className="rounded-[12px] rounded-tr-[4px] border border-white/20 bg-gradient-to-br from-[#232329] via-[#16161b] to-[#111114] px-4 py-3 text-[14.5px] leading-relaxed text-white">
            <p className="whitespace-pre-wrap">{message.text}</p>
          </div>
          <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px] text-[#7f7f87] tabular-nums">
            <span>You</span>
            <span aria-hidden="true">·</span>
            <span>{message.timestamp}</span>
          </div>
        </div>
      </div>
    );
  }

  const isError = message.variant === "error";
  const isUnknown = message.variant === "unknown";

  return (
    <div className="cg-enter flex justify-start">
      <div className="w-full max-w-[92%] sm:max-w-[84%]">
        <div
          className={`rounded-[12px] rounded-tl-[4px] border px-4 py-3.5 sm:px-5 sm:py-4 ${
            isError
              ? "border-red-400/35 bg-red-950/20"
              : isUnknown
              ? "border-white/14 bg-[#0d0d10]"
              : "border-white/14 bg-[#0b0b0e]/95"
          }`}
        >
          {/* Header line */}
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
            <span className="font-medium text-white">CampusGenie</span>
            {message.isSample && <span className="sample-tag">Sample</span>}
            {isUnknown && (
              <span className="text-[#9a9a9a]">· No matching source found</span>
            )}
            {isError && (
              <span className="text-red-300">· Request failed</span>
            )}
          </div>

          <p
            className={`text-[14.5px] leading-relaxed whitespace-pre-wrap ${
              isError ? "text-red-100" : isUnknown ? "text-[#d8d8d8]" : "text-[#f2f2f5]"
            }`}
          >
            {message.text}
          </p>

          {/* Error retry action */}
          {isError && onRetry && message.retryPrompt && (
            <div className="mt-3.5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onRetry(message.retryPrompt!)}
                className="btn-ghost h-9 px-3.5 text-[12.5px] whitespace-nowrap"
              >
                <svg
                  className="h-3.5 w-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <polyline points="3 3 3 8 8 8" />
                </svg>
                Retry
              </button>
              <span className="text-[12px] text-red-200/75">
                Click Retry to ask again.
              </span>
            </div>
          )}

          {/* Sources only render for normal grounded answers (never unknown or error) */}
          {!isError && !isUnknown && message.sources && message.sources.length > 0 && (
            <SourceList sources={message.sources} />
          )}
        </div>

        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#7f7f87] tabular-nums">
          <span>Assistant</span>
          <span aria-hidden="true">·</span>
          <span>{message.timestamp}</span>
        </div>
      </div>
    </div>
  );
}
