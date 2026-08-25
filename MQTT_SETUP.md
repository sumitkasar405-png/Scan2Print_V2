# Scan2Print — real printer connection (self-service, MQTT)

Your app is one central website — shops sign up and use it from a browser.
This setup lets "Print" send jobs to a real, physical printer even though
your backend is in the cloud, **with zero manual work per shop**. You (the
platform operator) do a one-time broker setup; every shop after that
handles its own printer connection entirely from the dashboard.

## What you do once, ever

Follow `backend/mosquitto/README.md` — install Mosquitto + the go-auth
plugin, point it at your backend, set a few env vars. About 15–20 minutes,
one time, for the whole platform.

## What every shop does, on their own, from their browser

1. Sign up / log in normally.
2. Go to **Printer Status**.
3. Under "Connect a real printer (remote shop)", click **"Set up real
   printer connection"**.
4. Click **"Download .env config"** — a ready-filled config file downloads.
5. On the PC that's actually connected to their printer: download the
   `print-agent` folder (from your open-source repo/releases), put the
   downloaded `.env` file inside it, then:
   ```
   npm install
   npm start
   ```
6. Their printer shows up as "ready" on the dashboard within ~30 seconds.
   No admin, no SSH, no one from your side involved.

## Why this works without per-shop admin work

- Each shop's dashboard click calls `POST /api/printers/agent-credentials`
  (`generateAgentCredentials` in `printerController.js`), which generates a
  random key, stores only its bcrypt hash on that shop's `PrintCenter`
  document, and returns the plaintext key once.
- When their Print Agent connects, Mosquitto's go-auth plugin calls your
  backend (`POST /api/mqtt/auth`, `POST /api/mqtt/acl` —
  `mqttAuthController.js`) to check that key dynamically, straight against
  MongoDB. Nothing on the broker itself is ever edited by hand again.
- Every shop's MQTT topics are namespaced by their own `centerId`
  (`scan2print/<centerId>/...`), and the ACL check enforces that a shop's
  key can only ever touch its own topics.

## What still needs the browser app to actually reach the printer

The Print Agent still has to run on **a machine that's physically able to
print** — plugged into or on the same network as the printer. That part is
unavoidable no matter the architecture: a cloud server can never reach a
printer sitting in someone's shop by itself. This setup just makes getting
that local piece running as close to "download and run" as possible.

## Known limitations of this version

- Test-print button isn't wired up for agent-connected printers yet — only
  real customer print jobs go through the agent for now.
- Multi-printer shops: pause/resume/restart act on whichever printer the
  OS lists first, not necessarily the one clicked. Regular print jobs
  always go to the correct printer by name.
- No offline queueing — a job sent while the shop's agent is offline isn't
  auto-retried once it reconnects; it needs to be resent from the
  dashboard.
- The Print Agent is a script you run with `npm start`, not a packaged
  installer/executable yet — see `print-agent/README.md` for keeping it
  running permanently with pm2 (Linux/Mac) or nssm (Windows).
