import { DrumIcon, GuitarIcon, HeadphonesIcon, KeysIcon, MicIcon, SlidersIcon } from "@/components/music/art";
import { Cable, Plug, Speaker, Usb } from "lucide-react";

/** Instrument art for an equipment category (animated on hover via CSS group). */
export function GearArt({ category, className }: { category: string; className?: string }) {
  switch (category) {
    case "guitar":
    case "bass":
      return <GuitarIcon className={className} />;
    case "drums":
      return <DrumIcon className={className} />;
    case "keyboard":
      return <KeysIcon className={className} />;
    case "microphone":
      return <MicIcon className={className} />;
    case "audio_interface":
      return <Usb className={className} />;
    case "speaker":
    case "amplifier":
      return <Speaker className={className} />;
    case "cable":
    case "instrument_cable":
      return <Cable className={className} />;
    case "adapter":
    case "connector":
      return <Plug className={className} />;
    case "stand":
      return <SlidersIcon className={className} />;
    default:
      return <HeadphonesIcon className={className} />;
  }
}
