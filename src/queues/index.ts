import { Worker } from "bullmq";
import {
  createPlaylistWorker,
  createTransitionWorker,
  closeQueues,
  type PlaylistItemJobData,
  type TransitionJobData,
} from "./playlistQueue";
import { checkAndAutoSkip } from "../services/autoSkipService";

let playlistWorker: Worker<PlaylistItemJobData> | null = null;
let transitionWorker: Worker<TransitionJobData> | null = null;
let autoSkipInterval: NodeJS.Timeout | null = null;

// Auto-skip check interval (in milliseconds)
const AUTO_SKIP_CHECK_INTERVAL = 5000; // Check every 5 seconds

/**
 * Initialize all queue workers
 */
export function initializeWorkers(): void {
  console.log("🚀 Initializing queue workers...");

  playlistWorker = createPlaylistWorker();
  transitionWorker = createTransitionWorker();

  // Start auto-skip checker
  startAutoSkipChecker();

  console.log("✅ Queue workers initialized");
}

/**
 * Start the auto-skip interval checker
 */
function startAutoSkipChecker(): void {
  if (autoSkipInterval) {
    clearInterval(autoSkipInterval);
  }

  autoSkipInterval = setInterval(async () => {
    try {
      await checkAndAutoSkip();
    } catch (error) {
      console.error("Error in auto-skip checker:", error);
    }
  }, AUTO_SKIP_CHECK_INTERVAL);

  console.log(`⏱️ Auto-skip checker started (every ${AUTO_SKIP_CHECK_INTERVAL / 1000}s)`);
}

/**
 * Gracefully close all workers and queues
 */
export async function shutdownWorkers(): Promise<void> {
  console.log("🔌 Shutting down queue workers...");

  // Stop auto-skip checker
  if (autoSkipInterval) {
    clearInterval(autoSkipInterval);
    autoSkipInterval = null;
  }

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
