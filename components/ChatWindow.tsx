"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  COLLEGE_NAME,
  SAMPLE_SUGGESTIONS,
  UNKNOWN_ANSWER,
  formatTimeLabel,
} from "@/lib/sample-data";
import {
  SESSION_HEADER_NAME,
  SESSION_STORAGE_KEY,
  normalizeSessionId,
} from "@/lib/session";
import type { ChatMessageItem, Persona, SourceCitation } from "@/lib/types";
import { AppShell } from "./AppShell";
import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";
import { PersonaSelector } from "./PersonaSelector";

const CHAT_TIMEOUT_MS = 45_000;

interface ChatApiSuccess {
  answer: string;
  isUnknown: boolean;
  sources: SourceCitation[];
  isSample: boolean;
  saved?: boolean;
  saveError?: string;
}

interface StoredMessageResponse {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources: SourceCitation[];
  timestamp: string;
  variant?: "normal" | "unknown";
  isSample?: boolean;
}

interface MessagesApiResponse {
  messages?: StoredMessageResponse[];
  configured?: boolean;
  error?: string;
}

interface ChatApiError {
  error?: string;
}

function getOrCreateBrowserSessionId(): string {
  try {
    const existing = normalizeSessionId(
      window.localStorage.getItem(SESSION_STORAGE_KEY)
    );
    if (existing) return existing;
  } catch {
    // Fallback to fresh in-memory UUID if storage is restricted
  }

  const fresh = crypto.randomUUID().toLowerCase();
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage write errors in private contexts
  }
  return fresh;
}

function rotateBrowserSessionId(): string {
  const fresh = crypto.randomUUID().toLowerCase();
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage write errors in private contexts
  }
  return fresh;
}

function mapStoredMessages(rows: StoredMessageResponse[]): ChatMessageItem[] {
  return rows.map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    sources: m.variant === "unknown" ? undefined : m.sources,
    timestamp: formatTimeLabel(new Date(m.timestamp)),
    variant: m.variant ?? "normal",
    isSample: Boolean(m.isSample),
  }));
}

export function ChatWindow() {
  const [persona, setPersona] = useState<Persona>("student");
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isWaiting, setIsWaiting] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const idCounterRef = useRef(0);

  const nextId = (suffix: "u" | "a") => {
    idCounterRef.current += 1;
    return `msg-${idCounterRef.current}-${suffix}`;
  };

  const loadHistory = useCallback(async (activeSessionId: string) => {
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;

    try {
      const response = await fetch("/api/messages", {
        method: "GET",
        headers: {
          [SESSION_HEADER_NAME]: activeSessionId,
        },
        cache: "no-store",
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as MessagesApiResponse;
      if (controller.signal.aborted) return;

      if (!response.ok) {
        setHistoryNotice(
          data.error ||
            "Could not load saved chat history right now. You can still ask questions."
        );
        return;
      }

      setHistoryNotice(null);
      setMessages(
        Array.isArray(data.messages) ? mapStoredMessages(data.messages) : []
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      if (!controller.signal.aborted) {
        setHistoryNotice(
          "Could not reach the history API right now. You can still chat normally."
        );
      }
    } finally {
      if (historyAbortRef.current === controller) {
        historyAbortRef.current = null;
        setIsLoadingHistory(false);
      }
    }
  }, []);

  useEffect(() => {
    const id = getOrCreateBrowserSessionId();
    sessionIdRef.current = id;
    const controller = new AbortController();
    historyAbortRef.current = controller;

    fetch("/api/messages", {
      method: "GET",
      headers: { [SESSION_HEADER_NAME]: id },
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response
          .json()
          .catch(() => ({}))) as MessagesApiResponse;
        if (controller.signal.aborted) return;

        if (!response.ok) {
          setHistoryNotice(
            data.error ||
              "Could not load saved chat history right now. You can still ask questions."
          );
          return;
        }

        setHistoryNotice(null);
        setMessages(
          Array.isArray(data.messages) ? mapStoredMessages(data.messages) : []
        );
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setHistoryNotice(
            "Could not reach the history API right now. You can still chat normally."
          );
        }
      })
      .finally(() => {
        if (historyAbortRef.current === controller) {
          historyAbortRef.current = null;
          setIsLoadingHistory(false);
        }
      });

    return () => {
      abortRef.current?.abort();
      controller.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isWaiting]);

  const cancelPendingRequest = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const resetChat = () => {
    cancelPendingRequest();
    historyAbortRef.current?.abort();
    sessionIdRef.current = rotateBrowserSessionId();
    setMessages([]);
    setInput("");
    setIsWaiting(false);
    setIsLoadingHistory(false);
    setHistoryNotice(null);
  };

  const callChatApi = async (question: string) => {
    const activeSessionId = sessionIdRef.current ?? getOrCreateBrowserSessionId();
    sessionIdRef.current = activeSessionId;

    cancelPendingRequest();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsWaiting(true);

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [SESSION_HEADER_NAME]: activeSessionId,
        },
        body: JSON.stringify({ question, persona }),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as ChatApiSuccess &
        ChatApiError;

      if (!response.ok) {
        const errorText =
          data.error ||
          (response.status === 429
            ? "Rate limit reached. Please wait a few seconds and click Retry."
            : "Something went wrong while contacting the assistant. Please click Retry.");

        setMessages((prev) => [
          ...prev,
          {
            id: nextId("a"),
            role: "assistant",
            text: errorText,
            timestamp: formatTimeLabel(),
            variant: "error",
            retryPrompt: question,
          },
        ]);
        return;
      }

      if (data.saved === false && data.saveError) {
        setHistoryNotice(data.saveError);
      } else if (data.saved === true) {
        setHistoryNotice(null);
      }

      const isUnknown = Boolean(data.isUnknown);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("a"),
          role: "assistant",
          text: data.answer || UNKNOWN_ANSWER,
          timestamp: formatTimeLabel(),
          variant: isUnknown ? "unknown" : "normal",
          sources: isUnknown ? undefined : data.sources,
          isSample: data.isSample ?? true,
        },
      ]);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        if (!timedOut) return;
        setMessages((prev) => [
          ...prev,
          {
            id: nextId("a"),
            role: "assistant",
            text: "The request timed out. Please click Retry.",
            timestamp: formatTimeLabel(),
            variant: "error",
            retryPrompt: question,
          },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("a"),
          role: "assistant",
          text: "Could not reach the server. Check your connection and click Retry.",
          timestamp: formatTimeLabel(),
          variant: "error",
          retryPrompt: question,
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsWaiting(false);
      }
    }
  };

  const sendQuestion = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isWaiting) return;

    const userMessage: ChatMessageItem = {
      id: nextId("u"),
      role: "user",
      text: trimmed,
      timestamp: formatTimeLabel(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    void callChatApi(trimmed);
  };

  const handleRetry = (promptText: string) => {
    if (isWaiting) return;
    setMessages((prev) => {
      const copy = [...prev];
      if (copy.length && copy[copy.length - 1].variant === "error") {
        copy.pop();
      }
      return copy;
    });
    void callChatApi(promptText);
  };

  const suggestions = SAMPLE_SUGGESTIONS[persona];

  return (
    <AppShell activePath="/" onNewChat={resetChat}>
      <div className="flex flex-1 flex-col min-h-0 h-[calc(100dvh-3.5rem)] lg:h-dvh">
        {/* Top workspace bar */}
        <div className="flex flex-col gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <PersonaSelector value={persona} onChange={setPersona} />
            <span className="hidden xl:inline text-[12px] text-[#8d8d95] truncate">
              Changes tone and suggestions only — not access control.
            </span>
          </div>
        </div>

        {/* Non-blocking history status notice */}
        {historyNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-300/20 bg-amber-950/20 px-4 py-2.5 text-[12.5px] text-amber-100 sm:px-6"
          >
            <p className="min-w-0 flex-1 leading-snug">{historyNotice}</p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const activeId =
                    sessionIdRef.current ?? getOrCreateBrowserSessionId();
                  sessionIdRef.current = activeId;
                  setIsLoadingHistory(true);
                  void loadHistory(activeId);
                }}
                className="btn-ghost h-8 px-3 text-[12px] whitespace-nowrap"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setHistoryNotice(null)}
                className="px-2 py-1 text-[12px] text-amber-200/80 hover:text-white whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Scrollable chat canvas */}
        <div className="flex-1 overflow-y-auto cg-scroll px-4 py-6 sm:px-6">
          <div className="mx-auto flex w-full max-w-[820px] flex-col">
            {isLoadingHistory && messages.length === 0 ? (
              <div
                className="flex flex-1 flex-col items-center justify-center py-20 text-center"
                role="status"
                aria-live="polite"
              >
                <div className="flex items-center gap-1.5 mb-3">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
                <p className="text-[13.5px] text-[#9a9a9a]">
                  Loading your saved chat history…
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="cg-enter flex flex-1 flex-col items-center justify-center py-10 sm:py-16 text-center">
                <div className="mb-5 inline-flex items-center gap-2 rounded-[5px] bg-gradient-to-r from-[#2c2c32] via-[#17171b] to-[#0d0d10] border border-white/14 px-3.5 py-1.5 text-[12px] text-[#e8e8ec]">
                  <span>{COLLEGE_NAME}</span>
                  <span className="text-white/25" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#b8b8c0]">Campus assistant</span>
                </div>

                <h1 className="max-w-[640px] text-[32px] sm:text-[44px] font-medium tracking-[-0.04em] leading-[1.1] text-white [text-wrap:balance]">
                  Ask{" "}
                  <span className="font-editorial text-[1.12em] text-[#b4b4bc]">
                    CampusGenie
                  </span>{" "}
                  about your college.
                </h1>

                <p className="mt-4 max-w-[520px] text-[14.5px] sm:text-[15.5px] leading-relaxed text-[#9a9a9a]">
                  {persona === "student"
                    ? "Get quick answers on admissions, labs, academics, and campus life—saved to your private browser session."
                    : "Review department notes, schedules, and facility info in a formal faculty tone."}
                </p>

                <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 text-left">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => sendQuestion(suggestion)}
                      className="btn-ghost w-full justify-between px-4 py-3.5 min-h-[54px] rounded-[10px] text-left text-[13.5px] leading-snug text-[#eaeaf0] whitespace-normal"
                    >
                      <span className="pr-3">{suggestion}</span>
                      <svg
                        className="h-4 w-4 shrink-0 text-[#9a9a9a]"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <line x1="7" y1="17" x2="17" y2="7" />
                        <polyline points="7 7 17 7 17 17" />
                      </svg>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5 pb-4">
                {messages.map((msg) => (
                  <ChatMessage key={msg.id} message={msg} onRetry={handleRetry} />
                ))}

                {/* Waiting / typing indicator */}
                {isWaiting && (
                  <div
                    className="cg-enter flex justify-start"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="rounded-[12px] rounded-tl-[4px] border border-white/14 bg-[#0b0b0e]/95 px-4 py-3.5">
                      <div className="mb-1.5 flex items-center gap-2 text-[11.5px]">
                        <span className="font-medium text-white">CampusGenie</span>
                        <span className="text-[#8d8d95]">Thinking…</span>
                      </div>
                      <div className="flex items-center gap-1.5 h-4">
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={endRef} />
              </div>
            )}
          </div>
        </div>

        {/* Sticky bottom composer */}
        <div className="border-t border-white/10 bg-black/75 px-4 py-3.5 backdrop-blur-xl sm:px-6 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full max-w-[820px]">
            <ChatInput
              value={input}
              onChange={setInput}
              onSubmit={() => sendQuestion(input)}
              disabled={isWaiting}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
