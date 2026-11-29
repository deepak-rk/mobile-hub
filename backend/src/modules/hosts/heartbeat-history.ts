import mongoose, { Schema, model } from 'mongoose';

/**
 * Heartbeats per host per minute, kept for two hours, so the Hosts page can
 * draw the last 60 minutes as a strip: a dead agent reads as a run of empty
 * minutes, a flaky one as a speckled strip. That shows *when* it broke, which
 * "offline" alone does not. One small upsert per heartbeat.
 */
interface IHeartbeatMinute {
  machineId: string;
  /** Minutes since the epoch. */
  minute: number;
  count: number;
  at: Date;
}

const schema = new Schema<IHeartbeatMinute>({
  machineId: { type: String, required: true },
  minute: { type: Number, required: true },
  count: { type: Number, required: true, default: 0 },
  at: { type: Date, required: true },
});
schema.index({ machineId: 1, minute: 1 }, { unique: true });
schema.index({ at: 1 }, { expireAfterSeconds: 2 * 60 * 60 });

export const HeartbeatMinute = model<IHeartbeatMinute>('HeartbeatMinute', schema);

export const HISTORY_MINUTES = 60;

/** Best effort: the history must never be the reason a heartbeat fails. */
export async function recordHeartbeatMinute(machineId: string, now = new Date()): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected) return;
  const minute = Math.floor(now.getTime() / 60_000);
  try {
    await HeartbeatMinute.updateOne(
      { machineId, minute },
      { $inc: { count: 1 }, $setOnInsert: { at: new Date(minute * 60_000) } },
      { upsert: true },
    );
  } catch (err) {
    // Two first beats in one minute can both try to insert; the loser just counts again.
    if ((err as { code?: number }).code === 11000) {
      await HeartbeatMinute.updateOne({ machineId, minute }, { $inc: { count: 1 } }).catch(() => undefined);
      return;
    }
    console.error('heartbeat history: could not record', err);
  }
}

/**
 * Heartbeat counts for the last 60 minutes per host, oldest first; the last
 * cell is the current, still-filling minute. An agent beating every 10 s
 * fills a minute with about 6.
 */
export async function getHeartbeatHistory(machineIds: string[], now = new Date()): Promise<Map<string, number[]>> {
  const current = Math.floor(now.getTime() / 60_000);
  const from = current - HISTORY_MINUTES + 1;
  const rows = await HeartbeatMinute.find({ machineId: { $in: machineIds }, minute: { $gte: from, $lte: current } }).lean();
  const out = new Map<string, number[]>(machineIds.map((id) => [id, new Array<number>(HISTORY_MINUTES).fill(0)]));
  for (const r of rows) {
    const cells = out.get(r.machineId);
    if (cells) cells[r.minute - from] = r.count;
  }
  return out;
}
