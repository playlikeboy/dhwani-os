"use server";
import { db } from "@/db";
import { run } from "../action";
import { retryFailedEmails } from "../services/email-log";

export async function retryFailedEmailsAction(input: { all: true } | { ids: string[] }) {
  return run((actor) => retryFailedEmails(db, actor, input), {
    revalidate: ["/admin/email-log"],
    limit: { name: "email-retry", max: 10, windowSeconds: 300 },
  });
}
