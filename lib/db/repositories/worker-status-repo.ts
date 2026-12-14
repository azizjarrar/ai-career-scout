// Repository for PM2 worker heartbeat, pause switch, and persisted send pacing state.
import { db } from "../client";

const WORKER_ID = "main-worker";

export async function getOrInitWorkerStatus() {
  return db.workerStatus.upsert({
    where: { id: WORKER_ID },
    create: { id: WORKER_ID },
    update: {},
  });
}

export async function recordWorkerHeartbeat() {
  return db.workerStatus.upsert({
    where: { id: WORKER_ID },
    create: { id: WORKER_ID, lastHeartbeatAt: new Date() },
    update: { lastHeartbeatAt: new Date() },
  });
}

export async function setWorkerPaused(isPaused: boolean) {
  return db.workerStatus.upsert({
    where: { id: WORKER_ID },
    create: { id: WORKER_ID, isPaused },
    update: { isPaused },
  });
}

export async function setNextAllowedSendAt(nextAllowedSendAt: Date) {
  return db.workerStatus.upsert({
    where: { id: WORKER_ID },
    create: { id: WORKER_ID, nextAllowedSendAt },
    update: { nextAllowedSendAt },
  });
}
