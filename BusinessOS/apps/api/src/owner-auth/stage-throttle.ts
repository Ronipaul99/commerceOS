import type { Redis } from "ioredis";

export async function allowStageRequest(redis: Pick<Redis, "multi">, id: string, limit: number, period: number) {
  const key = "owner-stage:" + id + ":" + Math.floor(Date.now() / (period * 1000));
  // Set the TTL atomically with the increment and keep the original TTL on repeats.
  const [increment, expiry] = await redis.multi().incr(key).expire(key, period, "NX").exec() ?? [];
  return !!increment && !!expiry && !increment[0] && !expiry[0]
    && typeof increment[1] === "number" && increment[1] <= limit;
}
