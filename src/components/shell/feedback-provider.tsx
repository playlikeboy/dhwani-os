"use client";
import { useEffect } from "react";
import { haptic, play, type SoundName } from "@/lib/sound";

/**
 * Global tactile layer: every button / link / tab press gets a pentatonic note and a
 * tiny haptic tick. Opt-out per element with data-sound="off", or pick a specific
 * sound with data-sound="success|strum|toggle|…".
 */
export function FeedbackProvider() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        "button, a[href], [role='tab'], [role='button'], [role='switch'], [role='menuitem'], summary, label[data-sound]",
      );
      if (!el || el.matches(":disabled, [aria-disabled='true']")) return;
      const s = el.dataset.sound;
      if (s === "off") return;
      const name: SoundName = s
        ? (s as SoundName)
        : el.closest("nav") || el.getAttribute("role") === "tab"
          ? "nav"
          : el.getAttribute("role") === "switch"
            ? "toggle"
            : "tap";
      play(name);
      haptic(name === "nav" ? 6 : 8);
    };
    document.addEventListener("pointerdown", onDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}
