import { Worker } from "bullmq";
import {
  createPlaylistWorker,
  createTransitionWorker,
  closeQueues,
  type PlaylistItemJobData,
  type TransitionJobData,
} from "./playlistQueue";

let playlistWorker: Worker<PlaylistItemJobData> | null = null;
let transitionWorker: Worker<TransitionJobData> | null = null;

/**
 * Initialize all queue workers
 */
export function initializeWorkers(): void {
  console.log("🚀 Initializing queue workers...");

  playlistWorker = createPlaylistWorker();
  transitionWorker = createTransitionWorker();

  console.log("✅ Queue workers initialized");
}

/**
 * Gracefully close all workers and queues
 */
export async function shutdownWorkers(): Promise<void> {
  console.log("🔌 Shutting down queue workers...");

  const workers = [playlistWorker, transitionWorker];

  await Promise.all(
    workers.map(async (worker) => {
      if (worker) {
        await worker.close();
      }
    })
  );

  await closeQueues();

  playlistWorker = null;
  transitionWorker = null;

  console.log("✅ Queue workers shut down");
}

export {
  getPlaylistQueue,
  getTransitionQueue,
  schedulePlaylistJobs,
  triggerEarlyTransition,
  PLAYLIST_QUEUE,
  TRANSITION_QUEUE,
  type PlaylistItemJobData,
  type TransitionJobData,
} from "./playlistQueue";
