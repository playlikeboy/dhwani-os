"use client";
import { createAuthClient } from "better-auth/react";
import { emailOTPClient, magicLinkClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({ plugins: [emailOTPClient(), magicLinkClient()] });
export const { signIn, signUp, signOut, useSession } = authClient;
