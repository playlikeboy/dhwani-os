"use client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { FeedbackProvider } from "./feedback-provider";
import { ServiceWorker } from "../pwa/service-worker";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      {children}
      <FeedbackProvider />
      <ServiceWorker />
      <Toaster
        position="top-center"
        richColors={false}
        toastOptions={{
          classNames: {
            toast:
              "!rounded-2xl !border !border-line !bg-surface !text-ink !shadow-2xl !font-sans [&_[data-description]]:!text-ink-2",
            success: "[&_[data-icon]]:!text-lime-text",
            error: "[&_[data-icon]]:!text-danger",
          },
        }}
      />
    </ThemeProvider>
  );
}
