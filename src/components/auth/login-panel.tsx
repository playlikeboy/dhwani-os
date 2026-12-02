"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Segmented } from "@/components/ui/form";
import { authClient, signIn, signUp } from "@/lib/auth-client";
import { play } from "@/lib/sound";


export function LoginPanel({
  googleEnabled,
  passwordEnabled,
  devLogin,
  error,
}: {
  googleEnabled: boolean;
  passwordEnabled: boolean;
  devLogin: boolean;
  error?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<"google" | "password" | "otp" | null>(null);
  const [mode, setMode] = React.useState<"otp" | "signin" | "signup">(devLogin ? "signin" : "otp");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otp, setOtp] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);
  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      toast.error("Enter your email first.");
      return;
    }
    setBusy("otp");
    const res = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
    setBusy(null);
    if (res.error) {
      play("error");
      toast.error(res.error.message ?? "Couldn't send the code");
      return;
    }
    play("success");
    setOtpSent(true);
    setOtp("");
    setCooldown(45);
    toast.success(`Code and sign-in link sent to ${email.trim()}`);
  };

  const verifyCode = async (code: string) => {
    setBusy("otp");
    const res = await signIn.emailOtp({ email: email.trim(), otp: code });
    if (res.error) {
      play("error");
      toast.error(/invalid|expired|attempt/i.test(res.error.message ?? "") ? res.error.message! : "That code didn't work.");
      setBusy(null);
      setOtp("");
      return;
    }
    play("success");
    router.replace("/auth/callback");
  };
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState(devLogin ? "admin@demo.dhwani.local" : "");
  const [password, setPassword] = React.useState(devLogin ? "dhwani-demo-2026" : "");
  const [remember, setRemember] = React.useState(true);

  React.useEffect(() => {
    if (!error) return;
    if (error === "magic" || error === "INVALID_TOKEN") {
      toast.error("That sign-in link expired or was already used. Request a fresh one.");
    } else {
      toast.error("Sign-in didn’t complete. Please try again.");
    }
  }, [error]);

  const google = async () => {
    setBusy("google");
    const res = await signIn.social({ provider: "google", callbackURL: "/auth/callback", errorCallbackURL: "/login?error=oauth" });
    if (res?.error) {
      play("error");
      toast.error(res.error.message ?? "Google sign-in failed");
      setBusy(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "otp") {
      if (!otpSent) await sendCode();
      else if (otp.length === 6) await verifyCode(otp);
      return;
    }
    setBusy("password");
    const res =
      mode === "signin"
        ? await signIn.email({ email, password, rememberMe: remember })
        : await signUp.email({ name: name.trim(), email, password });
    if (res.error) {
      play("error");
      const msg = res.error.message ?? "Something went wrong";
      toast.error(/invalid/i.test(msg) ? "Wrong email or password." : msg);
      setBusy(null);
      return;
    }
    play("success");
    router.replace("/auth/callback");
  };

  return (
    <div className="force-light space-y-5 text-ink">
      {googleEnabled ? (
        <Button
          size="xl"
          className="w-full gap-3 !bg-[#15150f] text-base !text-[#f3efe2] hover:!opacity-90"
          onClick={google}
          loading={busy === "google"}
          disabled={busy !== null}
          data-sound="strum"
        >
          <span className="flex size-7 items-center justify-center rounded-full bg-white">
            <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.5z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.5z" />
            </svg>
          </span>
          Continue with Google
        </Button>
      ) : null}

      {googleEnabled && (passwordEnabled || devLogin) ? (
        <div className="flex items-center gap-3 text-xs text-[#7b776a]">
          <span className="h-px flex-1 bg-[#d9d2bf]" /> or use email <span className="h-px flex-1 bg-[#d9d2bf]" />
        </div>
      ) : null}

      {passwordEnabled || devLogin ? (
        <form onSubmit={submit} className="space-y-3" autoComplete="on">
          {passwordEnabled ? (
            <Segmented
              aria-label="How do you want to sign in?"
              className="w-full [&>button]:flex-1"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setOtpSent(false);
              }}
              options={[
                { value: "otp", label: "Link & code" },
                { value: "signin", label: "Password" },
                { value: "signup", label: "New account" },
              ]}
            />
          ) : (
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#b97a00]">dev login · demo accounts</p>
          )}
          {mode === "signup" ? (
            <Field label="Your name">
              <Input name="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} />
            </Field>
          ) : null}
          <Field label="Email">
            <Input
              name="email"
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete={mode === "signup" ? "email" : "username"}
              readOnly={mode === "otp" && otpSent}
              required
            />
          </Field>
          {mode === "otp" ? (
            <>
              {otpSent ? (
                <Field
                  label="6-digit code"
                  hint={`Sent to ${email}. Tap the direct sign-in link in the email or enter the code here.`}
                >
                  <Input
                    name="otp"
                    value={otp}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setOtp(v);
                      if (v.length === 6) void verifyCode(v);
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoFocus
                    className="text-center font-mono text-2xl tracking-[0.5em]"
                    aria-label="One-time code"
                  />
                </Field>
              ) : null}
              <Button type="submit" size="lg" className="w-full" loading={busy === "otp"} disabled={busy !== null || (otpSent && otp.length !== 6)} data-sound="strum">
                {otpSent ? "Verify & sign in" : "Email me a sign-in link & code"}
              </Button>
              {otpSent ? (
                <button
                  type="button"
                  className="w-full text-center text-sm text-[#4f7300] disabled:text-[#7b776a]"
                  disabled={cooldown > 0 || busy !== null}
                  onClick={sendCode}
                >
                  {cooldown > 0 ? `Resend email in ${cooldown}s` : "Resend link & code"}
                </button>
              ) : (
                <p className="text-xs text-[#7b776a]">We’ll send a one-click sign-in link along with a 6-digit code. No password needed.</p>
              )}
            </>
          ) : (
          <>
          <Field label="Password" hint={mode === "signup" ? "At least 8 characters. Stored securely hashed — never in plain text." : undefined}>
            <Input
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={8}
              maxLength={128}
            />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[#4a483e]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-[#4f7300]" />
            Keep me signed in
          </label>
          <Button type="submit" size="lg" className="w-full" loading={busy === "password"} disabled={busy !== null} data-sound="strum">
            {mode === "signin" ? "Sign in" : "Create account"}
          </Button>
          {mode === "signup" ? (
            <p className="text-xs text-[#7b776a]">New accounts are reviewed by a Dhwani admin before they can book the room.</p>
          ) : null}
          </>
          )}
        </form>
      ) : null}

      {!googleEnabled && !passwordEnabled && !devLogin ? (
        <p className="text-center text-sm text-[#b97a00]">Sign-in isn’t configured on this server yet.</p>
      ) : null}
    </div>
  );
}
