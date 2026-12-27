'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// Shared advisory lock so the fan and light scripts (separate processes,
// possibly invoked concurrently by Cmd4 polling multiple characteristics
// at once) never talk to the device's single-connection TCP server at the
// same time. Uses atomic exclusive file creation as the mutex.
const LOCK_PATH = path.join(os.tmpdir(), 'homewerks_fan_device.lock');
const LOCK_STALE_MS = 10000;
const LOCK_WAIT_TIMEOUT_MS = 6000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireLock() {
  const start = Date.now();
  while (Date.now() - start < LOCK_WAIT_TIMEOUT_MS) {
    try {
      const fd = fs.openSync(LOCK_PATH, 'wx');
      fs.closeSync(fd);
      return true;
    } catch (e) {
      try {
        const stat = fs.statSync(LOCK_PATH);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          try { fs.unlinkSync(LOCK_PATH); } catch (e2) { /* raced, ignore */ }
          continue;
        }
      } catch (e3) { /* lock file vanished between checks, just retry */ }
      await sleep(50 + Math.floor(Math.random() * 100));
    }
  }
  return false;
}

function releaseLock() {
  try { fs.unlinkSync(LOCK_PATH); } catch (e) { /* already gone, fine */ }
}

async function withDeviceLock(fn) {
  const got = await acquireLock();
  if (!got) {
    // Couldn't get the lock in time: proceed anyway rather than hang
    // forever; the retry logic in the caller's own connection attempts
    // still provides a fallback.
    return fn();
  }
  try {
    return await fn();
  } finally {
    // Give the device's embedded TCP server a moment to fully tear down
    // the connection before the next waiter opens a new one.
    await sleep(250);
    releaseLock();
  }
}

module.exports = { withDeviceLock };
