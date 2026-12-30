"use client";

import Link from "next/link";
import { useEffect } from "react";
import { COLLEGE_SHORT_NAME } from "@/lib/sample-data";
import { useAuth } from "./AuthProvider";
import { useLanguage } from "./LanguageProvider";
import { LanguageSelector } from "./LanguageSelector";

interface SidebarProps {
  activePath: "/" | "/faq" | "/planner" | "/admin";
  isOpen: boolean;
  onClose: () => void;
  onNewChat?: () => void;
}

function NavIcon({ kind }: { kind: "chat" | "faq" | "planner" }) {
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
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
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
  const { status, userEmail, isLoggingOut, openModal, logout } = useAuth();
  const { t } = useLanguage();

  const navItems: Array<{
    href: "/" | "/faq" | "/planner";
    label: string;
    description: string;
    icon: "chat" | "faq" | "planner";
  }> = [
    { href: "/", label: t.nav.chat, description: t.nav.chatDesc, icon: "chat" },
    {
      href: "/planner",
      label: t.nav.planner,
      description: t.nav.plannerDesc,
      icon: "planner",
    },
    { href: "/faq", label: t.nav.faq, description: t.nav.faqDesc, icon: "faq" },
  ];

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
            prefetch={false}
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
            aria-label={t.nav.closeMenu}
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
              {t.nav.newChat}
            </button>
          ) : (
            <Link
              href="/"
              prefetch={false}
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
              {t.nav.newChat}
            </Link>
          )}
        </div>

        {/* Primary nav */}
        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto cg-scroll">
          <div className="px-2 pb-2 text-[11px] font-medium tracking-[0.06em] uppercase text-[#7f7f87]">
            {t.nav.workspace}
          </div>
          {navItems.map((item) => {
            const isActive = activePath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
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

        {/* Language selector */}
        {activePath !== "/admin" && (
          <div className="px-4 py-3 border-t border-white/10">
            <LanguageSelector variant="sidebar" />
          </div>
        )}

        {/* Account / session footer */}
        <div className="px-4 py-4 border-t border-white/10 space-y-2.5">
          {status === "authenticated" && userEmail ? (
            <>
              <div className="px-1">
                <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7f7f87]">
                  {t.nav.signedIn}
                </div>
                <div
                  className="mt-0.5 text-[12.5px] font-medium text-[#e4e4ea] truncate"
                  title={userEmail}
                >
                  {userEmail}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  void logout();
                  onClose();
                }}
                disabled={isLoggingOut}
                className="btn-ghost w-full h-10 px-3 text-[13px] whitespace-nowrap"
              >
                {isLoggingOut ? t.nav.loggingOut : t.nav.logOut}
              </button>
            </>
          ) : activePath !== "/admin" ? (
            <>
              <p className="px-1 text-[11.5px] leading-relaxed text-[#8d8d95]">
                {status === "loading" ? t.nav.checkingSession : t.nav.signInPrompt}
              </p>
              {status === "unauthenticated" && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openModal();
                  }}
                  className="btn-solid w-full h-10 px-3 text-[13px] whitespace-nowrap"
                >
                  {t.nav.signIn}
                </button>
              )}
            </>
          ) : (
            <div className="px-1 space-y-1">
              <div className="flex items-center gap-2">
                <span className="sample-tag">{t.nav.stageBadge}</span>
                <span className="text-[12px] text-[#d8d8d8] font-medium">
                  CampusGenie
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[#8d8d95]">
                {t.nav.stageNote}
              </p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
