# Homewerks bathroom fan in HomeKit (unofficial)

Put a Homewerks "SmartVent" bathroom exhaust fan (the one with the LED light) into Apple Home through Homebridge, controlled **locally over your
Wi-Fi**: no cloud, no Alexa, no extra hardware. The fan shows up as a **Switch** (the fan) and a **Lightbulb** (the light, with brightness and
color temperature).

> **Unofficial. Not affiliated with, endorsed by, or supported by Homewerks, Amazon or Apple.** Product names are used only to say what this works with.
> This project contains none of their code. The fan's local command set is not documented by the maker; what is here was worked out by trial on one fan.
> Use it at your own risk, and only on your own device on your own network.

## What it does

- **Fan on/off** as a HomeKit Switch.
- **Light on/off, brightness (0-100%) and color temperature** as a HomeKit Lightbulb. The fan's light has only four color steps, so HomeKit's slider snaps to the nearest one.
- State is **polled** every 15-21 seconds, so changes made with the wall switch or the Homewerks app show up in Home after a short delay.
- Not exposed: the Bluetooth speaker, Alexa, and fan speed (this fan model's local interface exposed on/off only in my testing).

## Tested on (exactly one fan)

Believed to be the **Homewerks 7148-01-AX** (110 CFM, LED light, Alexa built in, Bluetooth speakers; sold under the "SmartVent" name). I have not
confirmed the model against the device itself from this repo's data, so check your own label. Other Homewerks smart fans may speak the same protocol, or may not.
Run the read-only check in step 2 before you change anything.

## How it works

```
Home app  <->  Homebridge + Cmd4 plugin  --runs-->  scripts/fan.js, scripts/light.js  --TCP port 8899-->  the fan (on your Wi-Fi)
```

1. **[Cmd4](https://github.com/ztalbot2000/homebridge-cmd4)** is a published Homebridge plugin (by ztalbot2000, Apache-2.0) that exposes accessories whose state is read
   and written by a command you give it. Nothing from Cmd4 is copied here; you install it from npm.
2. Cmd4 runs `scripts/fan.js` or `scripts/light.js` as `script Get <name> <characteristic>` and `script Set <name> <characteristic> <value>`.
3. The script opens a TCP connection to the fan on **port 8899**, sends one framed JSON command, reads the reply, and prints `true`/`false` or a number for Cmd4.

### The protocol on port 8899

Every message (both directions) is a frame:

| Bytes | Content |
|---|---|
| 0-3 | Header `18 96 18 20` |
| 4-7 | Payload length, 32-bit little-endian |
| 8-19 | 12 zero bytes |
| 20-end | Payload: `MCU+PAS+` + JSON + `&` |

Example payload: `MCU+PAS+{"fan_power":"ON"}&`

| What | Set (no reply needed) | Read (send empty string, reply has the same key) |
|---|---|---|
| Fan | `{"fan_power":"ON"}` or `"OFF"` | `{"fan_power":""}` -> `{"fan_power":"ON"}` |
| Light | `{"light_power":"ON"}` or `"OFF"` | `{"light_power":""}` |
| Brightness | `{"percentage":0..100}` | `{"percentage":""}` |
| Color temperature | `{"colorTemperature":2200 \| 2700 \| 5500 \| 7000}` | `{"colorTemperature":""}` |

### Color temperature math

The fan's color scale runs **backwards** compared to Kelvin, and it only has four steps:

| Device value | Kelvin the script reports | HomeKit mired |
|---|---|---|
| 7000 | 2200 K (warmest) | 455 |
| 5500 | 3700 K | 270 |
| 2700 | 6500 K | 154 |
| 2200 | 7000 K (coolest) | 143 |

These are what the formula below computes. (An older comment in the original script labelled the steps warm / soft / cool / daylight with different Kelvin values that do not match
its own formula; I did not verify the fan's real light colors against a meter, so treat the Kelvin numbers as "what HomeKit shows", not measured.)

- Device -> Kelvin: `kelvin = 2200 + 7000 - device`
- Kelvin -> device: `raw = 2200 + 7000 - kelvin`, then pick the nearest of `2200, 2700, 5500, 7000`
- Mired <-> Kelvin: `1,000,000 / value`

### The one-connection quirk (why there is a lock)

The fan's built-in TCP server handles **one connection at a time**. Cmd4 polls several characteristics in parallel (the light alone has three), so two scripts would
collide and one would fail. Two things fix it:

1. `scripts/fan_device_lock.js` is a small file lock (exclusive-create a file in the temp folder; a stale lock is broken after 10 s; waits up to 6 s; holds 250 ms
   after each use so the fan can finish closing the connection).
2. Each connection attempt has a 1 s timeout and is retried up to 3 times with 150-350 ms of random delay.

If a read still fails after retries the script prints `false` (fan/light) or a default (brightness 100, color temperature 2700 K) rather than crashing Cmd4.

## Setup

You need: a working Homebridge, Node.js 18+ on the same machine, and the fan on the same network.

**Step 1: give the fan a fixed address.** In your router, reserve a DHCP address for the fan (so the script's target never changes). Find it by its connection in your router's client list.

**Step 2: check the fan answers (read-only, changes nothing).**

```bash
git clone https://github.com/hqwsjdsxd6-hue/homewerks-fan-homekit.git
cd homewerks-fan-homekit/scripts
cp config.example.json config.json      # then edit "host" to the fan's IP address
node fan.js Get "Bathroom Fan" On       # prints true or false
```

If it always prints `false` even when the fan is running, or hangs for several seconds, stop and see Troubleshooting.

**Step 3: install Cmd4.** In the Homebridge UI, search the plugins for `homebridge-cmd4` and install it (or `npm install -g homebridge-cmd4`).

**Step 4: add the accessories.** Copy [`docs/cmd4-config.example.json`](docs/cmd4-config.example.json) into your Homebridge `config.json` under `platforms`, and replace:

- `/PATH/TO/homewerks-fan-homekit/scripts/` with the real path to this folder,
- the `_bridge` username (any made-up MAC-style value that no other bridge uses) and port (any free port).

Keep a copy of your `config.json` first (`cp config.json config.json.bak`). The `_bridge` block puts the fan on its own child bridge, so a problem here cannot take
down your other accessories.

**Step 5: restart Homebridge, then add the child bridge in Apple Home** (Add Accessory, scan the child bridge's QR code from the Homebridge UI).

**Step 6: test.** Toggle the fan and light in the Home app. Then toggle the fan with the wall switch and check Home catches up within ~15 seconds.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Home shows "No Response" | The script took longer than the Cmd4 `timeout` (8 s). Check the fan's IP, check `node fan.js Get x On` by hand, and look for lock-file problems (below). |
| Always `false` | Wrong IP, fan not on Wi-Fi, or the command names differ on your model. Open a shell and test the port with `nc -vz FAN_IP 8899`. |
| Slow or flaky | Polling too aggressive. Raise the `interval` values. Make sure nothing else (another app, a second Homebridge) is connecting to port 8899. |
| Stuck waiting | A leftover lock file. Delete `homewerks_fan_device.lock` from your temp folder (`node -e "console.log(require('os').tmpdir())"`). |
| Color slider jumps | Expected: only four color steps exist. |
| Fan needs the cloud app first | Pair it once with the Homewerks app/Alexa so it joins your 2.4 GHz Wi-Fi; after that these scripts do not need the cloud. |

## Credits and unconfirmed items

- Cmd4: https://github.com/ztalbot2000/homebridge-cmd4 (author: ztalbot2000, Apache-2.0). Not copied; installed from npm.
- **TODO (source not found):** the fan's local command set was first mapped out by someone else online, and these scripts build on that. I could not find that source,
  so it is not credited here. If you know it, add the link here.
- **Unconfirmed:** whether the `MCU+PAS+` framing on port 8899 comes from a particular module vendor. Not claimed here.
- **Unconfirmed:** whether other Homewerks models speak this protocol.

## Note: the fan shows up as a Linkplay device on Bonjour

On the one fan I tested, a read-only mDNS/Bonjour browse showed the fan advertising itself as a **`_linkplay._tcp`** service (with an HTTPS 3.0 security flag and
UPnP), and ports 443, 49152 and 59152 were open besides 8899. It did **not** advertise AirPlay, RAOP or Spotify Connect, and nothing listened on the usual AirPlay ports.
The HTTPS port asked for a client certificate, so I could not read its status page. This only says what the fan announces on the network; I am **not** claiming that
the port 8899 protocol described above is Linkplay's.

## Using Claude (Claude Code) to walk you through it

See [`docs/CLAUDE_PROMPT.md`](docs/CLAUDE_PROMPT.md) for a prompt you can paste into Claude Code.

## License

MIT. See [LICENSE](LICENSE).
