import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Dhwani OS — Music Society of BIT Mesra",
    short_name: "Dhwani",
    description: "Book the music room, find bandmates, track your practice and own the stage.",
    start_url: "/dashboard?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    orientation: "portrait",
    background_color: "#0b0b0a",
    theme_color: "#0b0b0a",
    categories: ["music", "education", "social", "productivity"],
    lang: "en-IN",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    screenshots: [
      { src: "/screenshots/mobile-dashboard.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Your dashboard" },
      { src: "/screenshots/mobile-book.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Book the music room" },
      { src: "/screenshots/desktop-calendar.png", sizes: "1920x1080", type: "image/png", form_factor: "wide", label: "Room calendar" },
    ],
    shortcuts: [
      { name: "Book the room", short_name: "Book", url: "/bookings/new?source=shortcut", icons: [{ src: "/icons/shortcut-book.png", sizes: "96x96" }] },
      { name: "My bookings", short_name: "Bookings", url: "/bookings?source=shortcut", icons: [{ src: "/icons/shortcut-cal.png", sizes: "96x96" }] },
      { name: "Bands", short_name: "Bands", url: "/bands?source=shortcut", icons: [{ src: "/icons/shortcut-bands.png", sizes: "96x96" }] },
      { name: "Check in", short_name: "Check in", url: "/check-in?source=shortcut", icons: [{ src: "/icons/shortcut-checkin.png", sizes: "96x96" }] },
    ],
  };
}
