"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  LOCALIZED_SUGGESTIONS,
  UNKNOWN_ANSWERS,
} from "@/lib/i18n";
import {
  COLLEGE_NAME,
  formatTimeLabel,
} from "@/lib/sample-data";
import {
  SESSION_HEADER_NAME,
  SESSION_STORAGE_KEY,
  normalizeSessionId,
} from "@/lib/session";
import type { ChatMessageItem, Persona, SourceCitation } from "@/lib/types";
import { AppShell } from "./AppShell";
import { AuthGateCard } from "./AuthGateCard";
import { useAuth } from "./AuthProvider";
import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";
import { useLanguage } from "./LanguageProvider";
import { LanguageSelector } from "./LanguageSelector";
import { PersonaSelector } from "./PersonaSelector";

const CHAT_TIMEOUT_MS = 60_000;

interface StreamDonePayload {
  answer?: string;
  isUnknown?: boolean;
  sources?: SourceCitation[];
  isSample?: boolean;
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

function parseSseBlock(block: string): { event: string; data: string } | null {
  const lines = block.split("\n");
  let event = "message";
  const dataLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      event = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join("\n") };
}

export function ChatWindow() {
  const { status, openModal } = useAuth();
  const { t } = useLanguage();
  const autoPromptedRef = useRef(false);
  const resetHandlerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (status === "unauthenticated" && !autoPromptedRef.current) {
      autoPromptedRef.current = true;
      openModal();
    } else if (status === "authenticated") {
      autoPromptedRef.current = false;
    }
  }, [status, openModal]);

  return (
    <AppShell
      activePath="/"
      onNewChat={
        status === "authenticated"
          ? () => resetHandlerRef.current?.()
          : undefined
      }
    >
      {status === "loading" ? (
        <div
          className="flex flex-1 flex-col items-center justify-center px-4 py-20 text-center"
          role="status"
          aria-live="polite"
        >
          <div className="mb-3 flex items-center gap-1.5">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
          <p className="text-[13.5px] text-[#9a9a9a]">{t.nav.checkingSession}</p>
        </div>
      ) : status === "unauthenticated" ? (
        <AuthGateCard area="chat" />
      ) : (
        <AuthenticatedChatWorkspace
          onRegisterReset={(fn) => {
            resetHandlerRef.current = fn;
          }}
        />
      )}
    </AppShell>
  );
}

function AuthenticatedChatWorkspace({
  onRegisterReset,
}: {
  onRegisterReset: (fn: (() => void) | null) => void;
}) {
  const { markUnauthenticated } = useAuth();
  const { language, t } = useLanguage();
  const languageRef = useRef(language);
  const tRef = useRef(t);
  useEffect(() => {
    languageRef.current = language;
    tRef.current = t;
  }, [language, t]);

  const [persona, setPersona] = useState<Persona>("student");
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isWaiting, setIsWaiting] = useState(false);
  const [isStreamingText, setIsStreamingText] = useState(false);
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

  const loadHistory = useCallback(
    async (activeSessionId: string) => {
      historyAbortRef.current?.abort();
      const controller = new AbortController();
      historyAbortRef.current = controller;

      try {
        const response = await fetch("/api/messages", {
          method: "GET",
          credentials: "same-origin",
          headers: {
            [SESSION_HEADER_NAME]: activeSessionId,
            "X-Requested-With": "XMLHttpRequest",
            "x-language": languageRef.current,
          },
          cache: "no-store",
          signal: controller.signal,
        });

        const data = (await response.json().catch(() => ({}))) as MessagesApiResponse;
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          markUnauthenticated(tRef.current.authModal.sessionExpired);
          return;
        }

        if (!response.ok) {
          setHistoryNotice(data.error || tRef.current.chat.historyLoadError);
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
          setHistoryNotice(tRef.current.chat.historyLoadFallback);
        }
      } finally {
        if (historyAbortRef.current === controller) {
          historyAbortRef.current = null;
          setIsLoadingHistory(false);
        }
      }
    },
    [markUnauthenticated]
  );

  useEffect(() => {
    const id = sessionIdRef.current ?? getOrCreateBrowserSessionId();
    sessionIdRef.current = id;
    void loadHistory(id);

    return () => {
      abortRef.current?.abort();
      historyAbortRef.current?.abort();
    };
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isWaiting]);

  const cancelPendingRequest = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const resetChat = useCallback(() => {
    cancelPendingRequest();
    historyAbortRef.current?.abort();
    sessionIdRef.current = rotateBrowserSessionId();
    setMessages([]);
    setInput("");
    setIsWaiting(false);
    setIsStreamingText(false);
    setIsLoadingHistory(false);
    setHistoryNotice(null);
  }, [cancelPendingRequest]);

  useEffect(() => {
    onRegisterReset(resetChat);
    return () => onRegisterReset(null);
  }, [onRegisterReset, resetChat]);

  const callChatApi = async (question: string) => {
    const activeSessionId = sessionIdRef.current ?? getOrCreateBrowserSessionId();
    sessionIdRef.current = activeSessionId;

    cancelPendingRequest();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsWaiting(true);
    setIsStreamingText(false);

    const streamingMsgId = nextId("a");
    let createdBubble = false;
    let receivedDone = false;
    let streamedText = "";

    const showStreamError = (errorText: string) => {
      const failureMessage: ChatMessageItem = {
        id: createdBubble ? streamingMsgId : nextId("a"),
        role: "assistant",
        text: errorText,
        timestamp: formatTimeLabel(),
        variant: "error",
        isStreaming: false,
        sources: undefined,
        retryPrompt: question,
      };

      setMessages((prev) => {
        if (createdBubble) {
          return prev.map((m) => (m.id === streamingMsgId ? failureMessage : m));
        }
        return [...prev, failureMessage];
      });
    };

    const appendDelta = (chunk: string) => {
      streamedText += chunk;
      if (!createdBubble) {
        createdBubble = true;
        setIsStreamingText(true);
        const bubble: ChatMessageItem = {
          id: streamingMsgId,
          role: "assistant",
          text: streamedText,
          timestamp: formatTimeLabel(),
          variant: "normal",
          isStreaming: true,
        };
        setMessages((prev) => [...prev, bubble]);
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamingMsgId
            ? { ...m, text: streamedText, isStreaming: true }
            : m
        )
      );
    };

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);

    try {
      const requestLanguage = languageRef.current;
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          [SESSION_HEADER_NAME]: activeSessionId,
          "X-Requested-With": "XMLHttpRequest",
          "x-language": requestLanguage,
        },
        body: JSON.stringify({ question, persona, language: requestLanguage }),
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";

      if (response.status === 401) {
        const data = (await response.json().catch(() => ({}))) as ChatApiError;
        setInput(question);
        markUnauthenticated(
          data.error || tRef.current.authModal.sessionExpired
        );
        return;
      }

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as ChatApiError;
        const errorText =
          data.error ||
          (response.status === 429
            ? tRef.current.chat.busyError
            : tRef.current.chat.genericError);
        showStreamError(errorText);
        return;
      }

      if (!response.body || !contentType.includes("text/event-stream")) {
        showStreamError(tRef.current.chat.streamOpenError);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handleParsedEvent = (eventName: string, rawData: string) => {
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawData) as Record<string, unknown>;
        } catch {
          return;
        }

        if (eventName === "delta") {
          const text = typeof parsed.text === "string" ? parsed.text : "";
          if (text) {
            appendDelta(text);
          }
          return;
        }

        if (eventName === "error") {
          const msg =
            typeof parsed.error === "string" && parsed.error.trim()
              ? parsed.error
              : tRef.current.chat.streamInterruptedError;
          receivedDone = true;
          showStreamError(msg);
          return;
        }

        if (eventName === "done") {
          receivedDone = true;
          const payload = parsed as StreamDonePayload;
          if (payload.saved === false && payload.saveError) {
            setHistoryNotice(payload.saveError);
          } else if (payload.saved === true) {
            setHistoryNotice(null);
          }

          const isUnknown = Boolean(payload.isUnknown);
          const localizedUnknown = UNKNOWN_ANSWERS[requestLanguage];
          const finalText =
            (typeof payload.answer === "string" && payload.answer.trim()) ||
            streamedText.trim() ||
            localizedUnknown;

          const finalMessage: ChatMessageItem = {
            id: createdBubble ? streamingMsgId : nextId("a"),
            role: "assistant",
            text: isUnknown ? localizedUnknown : finalText,
            timestamp: formatTimeLabel(),
            variant: isUnknown ? "unknown" : "normal",
            sources: isUnknown ? undefined : payload.sources,
            isSample: Boolean(payload.isSample),
            isStreaming: false,
          };

          setMessages((prev) => {
            if (createdBubble) {
              return prev.map((m) => (m.id === streamingMsgId ? finalMessage : m));
            }
            return [...prev, finalMessage];
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, "\n");

        let separatorIndex = buffer.indexOf("\n\n");
        while (separatorIndex !== -1) {
          const block = buffer.slice(0, separatorIndex);
          buffer = buffer.slice(separatorIndex + 2);
          const parsedBlock = parseSseBlock(block);
          if (parsedBlock) {
            handleParsedEvent(parsedBlock.event, parsedBlock.data);
          }
          separatorIndex = buffer.indexOf("\n\n");
        }
      }

      // Flush any trailing block left in buffer at stream end
      const trailing = buffer.trim();
      if (trailing) {
        const parsedBlock = parseSseBlock(trailing);
        if (parsedBlock) {
          handleParsedEvent(parsedBlock.event, parsedBlock.data);
        }
      }

      // Broken stream check: ended without a done or error event
      if (!receivedDone) {
        showStreamError(tRef.current.chat.streamDroppedError);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        if (!timedOut) return;
        showStreamError(tRef.current.chat.timeoutError);
        return;
      }
      showStreamError(tRef.current.chat.streamInterruptedError);
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsWaiting(false);
        setIsStreamingText(false);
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

  const suggestions = LOCALIZED_SUGGESTIONS[language][persona];

  return (
      <div className="flex flex-1 flex-col min-h-0 h-[calc(100dvh-3.5rem)] lg:h-dvh">
        {/* Top workspace bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <PersonaSelector value={persona} onChange={setPersona} />
            <span className="hidden xl:inline text-[12px] text-[#8d8d95] truncate">
              {t.chat.toneNote}
            </span>
          </div>
          <LanguageSelector variant="compact" />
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
                {t.chat.retry}
              </button>
              <button
                type="button"
                onClick={() => setHistoryNotice(null)}
                className="px-2 py-1 text-[12px] text-amber-200/80 hover:text-white whitespace-nowrap"
              >
                {t.chat.dismiss}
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
                  {t.chat.loadingHistory}
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="cg-enter flex flex-1 flex-col items-center justify-center py-10 sm:py-16 text-center">
                <div className="mb-5 inline-flex items-center gap-2 rounded-[5px] bg-gradient-to-r from-[#2c2c32] via-[#17171b] to-[#0d0d10] border border-white/14 px-3.5 py-1.5 text-[12px] text-[#e8e8ec]">
                  <span>{COLLEGE_NAME}</span>
                  <span className="text-white/25" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#b8b8c0]">{t.chat.heroTag}</span>
                </div>

                <h1 className="max-w-[640px] text-[32px] sm:text-[44px] font-medium tracking-[-0.04em] leading-[1.1] text-white [text-wrap:balance]">
                  {t.chat.heroTitlePrefix ? `${t.chat.heroTitlePrefix} ` : ""}
                  <span className="font-editorial text-[1.12em] text-[#b4b4bc]">
                    {t.chat.heroTitleAccent}
                  </span>
                  {t.chat.heroTitleSuffix ? ` ${t.chat.heroTitleSuffix}` : ""}
                </h1>

                <p className="mt-4 max-w-[520px] text-[14.5px] sm:text-[15.5px] leading-relaxed text-[#9a9a9a]">
                  {persona === "student"
                    ? t.chat.heroSubtitleStudent
                    : t.chat.heroSubtitleFaculty}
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

                {/* Waiting indicator before the first streamed token arrives */}
                {isWaiting && !isStreamingText && (
                  <div
                    className="cg-enter flex justify-start"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="rounded-[12px] rounded-tl-[4px] border border-white/14 bg-[#0b0b0e]/95 px-4 py-3.5">
                      <div className="mb-1.5 flex items-center gap-2 text-[11.5px]">
                        <span className="font-medium text-white">CampusGenie</span>
                        <span className="text-[#8d8d95]">
                          {t.chat.searchingThinking}
                        </span>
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
  );
}
