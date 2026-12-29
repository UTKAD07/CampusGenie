"use client";

import Link from "next/link";
import { useEffect } from "react";
import { COLLEGE_SHORT_NAME } from "@/lib/sample-data";

interface SidebarProps {
  activePath: "/" | "/faq" | "/admin";
  isOpen: boolean;
  onClose: () => void;
  onNewChat?: () => void;
}

const NAV_ITEMS: Array<{
  href: "/" | "/faq" | "/admin";
  label: string;
  description: string;
  icon: "chat" | "faq" | "admin";
}> = [
  { href: "/", label: "Chat", description: "Ask campus questions", icon: "chat" },
  { href: "/faq", label: "FAQ", description: "Browse by category", icon: "faq" },
  { href: "/admin", label: "Admin", description: "Manage PDFs (preview)", icon: "admin" },
];

function NavIcon({ kind }: { kind: "chat" | "faq" | "admin" }) {
  if (kind === "chat") {
    return (
      <svg
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (kind === "faq") {
    return (
      <svg
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    );
  }
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="18" x2="12" y2="12" />
      <polyline points="9 15 12 12 15 15" />
    </svg>
  );
}

export function BrandMark() {
  return (
    <svg
      className="h-5 w-5 shrink-0 text-white"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <g transform="rotate(-30 12 12)">
        <circle cx="7.3" cy="3.2" r="1.45" />
        <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
        <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
        <circle cx="16.7" cy="20.8" r="1.45" />
      </g>
    </svg>
  );
}

export function Sidebar({ activePath, isOpen, onClose, onNewChat }: SidebarProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  return (
    <>
      {/* Mobile backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-black/65 backdrop-blur-md transition-opacity duration-200 lg:hidden ${
          isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      />

      <aside
        aria-label="CampusGenie navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] shrink-0 flex-col border-r border-white/12 bg-[#060608]/95 backdrop-blur-xl transition-transform duration-200 ease-out lg:static lg:translate-x-0 lg:bg-[#050507]/80 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand header */}
        <div className="flex items-center justify-between px-5 pt-6 pb-5 border-b border-white/10">
          <Link
            href="/"
            onClick={onClose}
            className="flex items-center gap-2.5 text-white whitespace-nowrap shrink-0"
          >
            <BrandMark />
            <div className="leading-tight">
              <div className="text-[15.5px] font-semibold tracking-[-0.03em]">
                Campus<span className="font-normal text-white/80">Genie</span>
              </div>
              <div className="text-[11.5px] text-[#9a9a9a] tracking-[-0.01em]">
                {COLLEGE_SHORT_NAME}
              </div>
            </div>
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/14 bg-white/[0.04] text-white/80 hover:text-white hover:border-white/30 lg:hidden"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* New chat action */}
        <div className="px-4 pt-4">
          {onNewChat ? (
            <button
              type="button"
              onClick={() => {
                onNewChat();
                onClose();
              }}
              className="btn-solid w-full h-10 px-4 text-[13.5px] whitespace-nowrap"
            >
              <svg
                className="h-3.5 w-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              New chat
            </button>
          ) : (
            <Link
              href="/"
              onClick={onClose}
              className="btn-solid w-full h-10 px-4 text-[13.5px] whitespace-nowrap"
            >
              <svg
                className="h-3.5 w-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              New chat
            </Link>
          )}
        </div>

        {/* Primary nav */}
        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto cg-scroll">
          <div className="px-2 pb-2 text-[11px] font-medium tracking-[0.06em] uppercase text-[#7f7f87]">
            Workspace
          </div>
          {NAV_ITEMS.map((item) => {
            const isActive = activePath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={isActive ? "page" : undefined}
                className={`group flex items-center gap-3 rounded-[8px] px-3 py-2.5 min-h-[44px] transition-all duration-200 ${
                  isActive
                    ? "metallic-active"
                    : "border border-transparent text-[#c8c8ce] hover:text-white hover:bg-white/[0.05] hover:border-white/10"
                }`}
              >
                <NavIcon kind={item.icon} />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium leading-tight whitespace-nowrap truncate">
                    {item.label}
                  </div>
                  <div
                    className={`text-[11.5px] leading-tight mt-0.5 truncate ${
                      isActive ? "text-[#b8b8c0]" : "text-[#7f7f87] group-hover:text-[#9a9a9a]"
                    }`}
                  >
                    {item.description}
                  </div>
                </div>
              </Link>
            );
          })}
        </nav>

        {/* Quiet sample notice footer */}
        <div className="px-5 py-4 border-t border-white/10 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="sample-tag">Stage 5</span>
            <span className="text-[12px] text-[#d8d8d8] font-medium">CampusGenie</span>
          </div>
          <p className="text-[11.5px] leading-relaxed text-[#8d8d95]">
            Vector search over FAQs and uploaded PDFs with page citations.
          </p>
        </div>
      </aside>
    </>
  );
}
