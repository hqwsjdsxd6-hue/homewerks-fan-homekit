#!/usr/bin/env node
'use strict';
const net = require('net');
const { withDeviceLock } = require('./fan_device_lock');
const { host: HOST, port: PORT } = require('./fan-config');

const FRAME_HEADER = Buffer.from([0x18, 0x96, 0x18, 0x20]);
const FRAME_PADDING = Buffer.alloc(12, 0);
const PREFIX = 'MCU+PAS+';
const SUFFIX = '&';
const TIMEOUT_MS = 1000;
const MAX_ATTEMPTS = 3;

function buildFrame(obj) {
  const payload = PREFIX + JSON.stringify(obj) + SUFFIX;
  const payloadBuf = Buffer.from(payload, 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(payloadBuf.length, 0);
  return Buffer.concat([FRAME_HEADER, lenBuf, FRAME_PADDING, payloadBuf]);
}

function parseResponses(str) {
  const results = [];
  let searchStart = 0;
  while (true) {
    const start = str.indexOf(PREFIX, searchStart);
    if (start === -1) break;
    const jstart = start + PREFIX.length;
    const end = str.indexOf(SUFFIX, jstart);
    if (end === -1) break;
    try {
      results.push(JSON.parse(str.slice(jstart, end).trim()));
    } catch (e) { /* ignore malformed frame */ }
    searchStart = end + SUFFIX.length;
  }
  return results;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The device's embedded TCP server appears to only handle one connection
// at a time, and Cmd4 fires Get calls for multiple characteristics
// concurrently, so a single connection attempt can lose the race. Retry
// a few times with jittered backoff before giving up.
const SENTINEL = Symbol('no-response');

function attemptOnce(command, wantResponseKey) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: HOST, port: PORT });
    let buf = '';
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch (e) { /* ignore */ }
      resolve(result);
    };
    socket.setTimeout(TIMEOUT_MS);
    socket.on('connect', () => {
      socket.write(buildFrame(command));
      if (!wantResponseKey) {
        setTimeout(() => finish(null), 300);
      }
    });
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (wantResponseKey) {
        const parsed = parseResponses(buf);
        for (const p of parsed) {
          if (Object.prototype.hasOwnProperty.call(p, wantResponseKey)) {
            finish(p[wantResponseKey]);
            return;
          }
        }
      }
    });
    socket.on('timeout', () => finish(SENTINEL));
    socket.on('error', () => finish(SENTINEL));
  });
}

async function sendAndMaybeWait(command, wantResponseKey) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await attemptOnce(command, wantResponseKey);
    if (result !== SENTINEL) return result;
    if (attempt < MAX_ATTEMPTS) {
      await sleep(150 + Math.floor(Math.random() * 200));
    }
  }
  return null;
}

// Device color-temp scale is inverted from standard Kelvin:
// kelvin = 2200 + 7000 - device, so 7000 -> 2200K (warmest) ... 2200 -> 7000K (coolest).
// Real light colors were not measured; these are the values HomeKit sees.
const MIN_K = 2200;
const MAX_K = 7000;
const DEVICE_TEMPS = [2200, 2700, 5500, 7000];

function deviceToKelvin(deviceTemp) {
  return MIN_K + MAX_K - deviceTemp;
}

function kelvinToDevice(kelvin) {
  const raw = MIN_K + MAX_K - kelvin;
  return DEVICE_TEMPS.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
}

function kelvinToMired(kelvin) {
  return Math.round(1000000 / kelvin);
}

function miredToKelvin(mired) {
  return Math.round(1000000 / mired);
}

async function main() {
  const action = process.argv[2];
  const characteristic = process.argv[4];

  await withDeviceLock(async () => {
    if (action === 'Get') {
      if (characteristic === 'Brightness') {
        const val = await sendAndMaybeWait({ percentage: '' }, 'percentage');
        const pct = (typeof val === 'number' && val <= 100) ? val : 100;
        console.log(pct);
      } else if (characteristic === 'ColorTemperature') {
        const val = await sendAndMaybeWait({ colorTemperature: '' }, 'colorTemperature');
        const deviceTemp = (typeof val === 'number') ? val : 2700;
        console.log(kelvinToMired(deviceToKelvin(deviceTemp)));
      } else {
        const val = await sendAndMaybeWait({ light_power: '' }, 'light_power');
        console.log(val === 'ON' ? 'true' : 'false');
      }
    } else if (action === 'Set') {
      const value = process.argv[5];
      if (characteristic === 'Brightness') {
        const pct = Math.max(0, Math.min(100, parseInt(value, 10) || 0));
        await sendAndMaybeWait({ percentage: pct }, null);
      } else if (characteristic === 'ColorTemperature') {
        const mired = parseInt(value, 10);
        const kelvin = miredToKelvin(mired);
        const deviceTemp = kelvinToDevice(kelvin);
        await sendAndMaybeWait({ colorTemperature: deviceTemp }, null);
      } else {
        const on = value === 'true' || value === '1';
        await sendAndMaybeWait({ light_power: on ? 'ON' : 'OFF' }, null);
      }
    }
  });
}

main();
