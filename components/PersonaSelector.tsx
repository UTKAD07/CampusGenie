"use client";

import type { Persona } from "@/lib/types";

interface PersonaSelectorProps {
  value: Persona;
  onChange: (next: Persona) => void;
}

export function PersonaSelector({ value, onChange }: PersonaSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Response style"
      className="inline-flex items-center gap-1 rounded-[8px] border border-white/14 bg-[#0b0b0e] p-1 shrink-0"
    >
      {(["student", "faculty"] as const).map((option) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option)}
            className={`px-3 py-1.5 min-h-[34px] rounded-[6px] text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-all duration-200 ${
              active
                ? "metallic-active"
                : "text-[#9a9a9a] hover:text-white border border-transparent"
            }`}
          >
            {option === "student" ? "Student" : "Faculty"}
          </button>
        );
      })}
    </div>
  );
}
