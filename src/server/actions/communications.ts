"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  campaignRecipientCount,
  cancelCampaign,
  countRecipients,
  previewCampaign,
  retryFailedDeliveries,
  saveDraft,
  scheduleCampaign,
  sendCampaignNow,
  sendTestEmail,
} from "../services/campaigns";
import { searchEligibleMembers } from "../services/campaign-search";

const PATHS = ["/admin/communications"];

export async function countRecipientsAction(audience: unknown) {
  return run((actor) => countRecipients(db, actor, audience));
}
export async function campaignCountAction(campaignId: string) {
  return run((actor) => campaignRecipientCount(db, actor, campaignId));
}
export async function previewCampaignAction(input: unknown) {
  return run(async (actor) => previewCampaign(actor, input));
}
export async function saveCampaignDraftAction(input: unknown) {
  return run((actor) => saveDraft(db, actor, input), {
    revalidate: PATHS,
    message: "Draft saved",
    limit: { name: "campaign-save", max: 60, windowSeconds: 600 },
  });
}
export async function sendTestEmailAction(campaignId: string) {
  return run((actor) => sendTestEmail(db, actor, { campaignId }), {
    limit: { name: "campaign-test", max: 10, windowSeconds: 600 },
  });
}
export async function scheduleCampaignAction(input: unknown) {
  return run((actor) => scheduleCampaign(db, actor, input), { revalidate: PATHS, message: "Scheduled" });
}
export async function cancelCampaignAction(campaignId: string) {
  return run((actor) => cancelCampaign(db, actor, { campaignId }), { revalidate: PATHS, message: "Cancelled" });
}
export async function sendCampaignNowAction(input: unknown) {
  return run((actor) => sendCampaignNow(db, actor, input), {
    revalidate: PATHS,
    message: "Sending started",
    limit: { name: "campaign-send", max: 5, windowSeconds: 3600 },
  });
}
export async function retryFailedAction(campaignId: string) {
  return run((actor) => retryFailedDeliveries(db, actor, { campaignId }), {
    revalidate: PATHS,
    message: "Failed deliveries re-queued",
    limit: { name: "campaign-retry", max: 10, windowSeconds: 3600 },
  });
}
export async function searchRecipientsAction(query: string) {
  return run((actor) => searchEligibleMembers(db, actor, query));
}
