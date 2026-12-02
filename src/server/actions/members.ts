"use server";
import { db } from "@/db";
import { run } from "../action";
import { findBandmates } from "../services/directory";

export async function findBandmatesAction(input: unknown) {
  return run((actor) => findBandmates(db, actor, input), {
    limit: { name: "bandmates", max: 60, windowSeconds: 600 },
  });
}
