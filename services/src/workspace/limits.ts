export const ROOM_FILES_BYTES = 104_857_600;
export const MAX_ROOM_FILE_BYTES = 26_214_400;
export const MAX_ROOM_FILES = 1000;

export const TOO_BIG = "Room files are 25 MB at most.";
export const OVER_QUOTA = "The room's files would pass 100 MB.";
export const TOO_MANY = "A room keeps 1,000 files at most.";

/**
 * Folders the sandbox may create but that are never synced to the room. `.skills` holds copies of the run's skills,
 * so they never become room files, and an edit made there is thrown away with the session.
 */
// The last three are the sandbox's own IPython profile and Node runners, which it writes into the working folder.
export const SKIPPED_DIRS = [".git", "node_modules", ".venv", "venv", "__pycache__", ".cache", ".skills", ".ipython", "nodejs-js-execution", "nodejs-ts-execution"];

const SANDBOX_MICROS_PER_SEC = 61;

/** Wall time is charged in whole seconds, at least one. */
export const sandboxCostMicros = (ms: number): number => Math.max(1, Math.ceil(ms / 1000)) * SANDBOX_MICROS_PER_SEC;
