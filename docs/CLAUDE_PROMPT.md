# A prompt to give Claude

Paste this into Claude Code, running on the machine that hosts your Homebridge. Replace the bracketed parts.

```
I want to control my Homewerks bathroom fan (fan and light) in Apple Home through Homebridge, locally, using this repo:
https://github.com/hqwsjdsxd6-hue/homewerks-fan-homekit

Please follow its README step by step, and stop to ask me before each change. Rules:
- Read-only first: help me find the fan's IP in my router (I will tell you my router type: [UniFi / other]), then run the read-only check
  (node scripts/fan.js Get "Bathroom Fan" On) before changing anything.
- Back up my Homebridge config.json (copy it with a timestamp) before editing it, and tell me the backup path and how to undo.
- Install the Cmd4 plugin (homebridge-cmd4) from npm, add the two accessories from docs/cmd4-config.example.json on their own child bridge
  with an unused port and a made-up MAC-style username, and replace the placeholder paths with the real ones.
- Put the fan's IP in scripts/config.json (not committed), never in any file that gets published.
- Restart only what is needed, then check the Homebridge log for errors and test fan on/off, light on/off, brightness and color temperature.
- Do not print or commit my IPs, MAC addresses, or Homebridge pairing PIN/QR in anything you show or save outside this machine.
- If the read-only check does not work (wrong answers, no reply on port 8899), stop and tell me instead of guessing at other commands.
My fan IP is: [FAN_IP]   My Homebridge config path is: [PATH]
```

Notes for the person using it:
- The README's protocol section lists every command that is known to work; if Claude suggests others, treat them as untested.
- You still add the new child bridge to the Home app yourself, with the QR code from the Homebridge UI.
