# Mosquitto broker — one-time platform setup

You (the platform operator) do this **once**, ever. After it's done, every
shop that signs up on the website gets a working real-printer connection
entirely by themselves — no SSH, no scripts, nothing from you.

## 1. Install Mosquitto + the go-auth plugin

```bash
sudo apt update
sudo apt install mosquitto mosquitto-clients

# mosquitto-go-auth isn't in the default apt repos — grab a prebuilt release
# for your OS/arch from https://github.com/iegomez/mosquitto-go-auth/releases
# and place the .so file where your mosquitto.conf points to it, e.g.:
sudo cp mosquitto-go-auth.so /usr/lib/mosquitto-go-auth.so
```

## 2. TLS certificate

```bash
sudo certbot certonly --standalone -d mqtt.yourdomain.com
```

## 3. Copy the config

```bash
sudo cp backend/mosquitto/mosquitto.conf.example /etc/mosquitto/conf.d/scan2print.conf
sudo nano /etc/mosquitto/conf.d/scan2print.conf
```
Fill in:
- the TLS cert paths (from step 2)
- `auth_opt_http_host` — your backend's hostname
- `auth_opt_http_getuser_uri` / `auth_opt_http_aclcheck_uri` — replace
  `YOUR_MQTT_HTTP_PLUGIN_SECRET` with a long random string you make up

## 4. Set matching env vars on the backend

In `backend/.env`:
```
MQTT_URL=mqtts://mqtt.yourdomain.com:8883
MQTT_PUBLIC_URL=mqtts://mqtt.yourdomain.com:8883
MQTT_HTTP_PLUGIN_SECRET=the-same-long-random-string-from-step-3
MQTT_BACKEND_USERNAME=scan2print_backend
MQTT_BACKEND_PASSWORD=pick-a-strong-password-here
PUBLIC_API_BASE_URL=https://api.yourdomain.com
```
(`MQTT_BACKEND_USERNAME`/`PASSWORD` is a single fixed account the backend
itself uses to talk to every shop's topics — it's validated against these
env vars directly in `mqttAuthController.js`, no database lookup, no
per-shop setup.)

## 5. Restart everything

```bash
sudo systemctl restart mosquitto
```
Restart your backend too. Look for `MQTT connected — subscribing to agent
channels` in its logs.

## That's it — this is the ONLY manual setup, ever

From here on, any shop can:
1. Sign up on your website normally.
2. Go to **Printer Status** in the dashboard.
3. Click **"Set up real printer connection"** (self-service — see
   `printerController.js`'s `generateAgentCredentials`).
4. Download the pre-filled agent config and run the Print Agent.

No admin involvement, no scripts, for any shop, ever.

## How the dynamic auth actually works

Every time a shop's Print Agent connects, Mosquitto (via the go-auth
plugin) calls your own backend:
- `POST /api/mqtt/auth` — "is this username/password combination valid?"
  → backend checks it against that shop's `mqttApiKeyHash` in MongoDB
- `POST /api/mqtt/acl` — "can this username touch this topic?"
  → backend checks the topic is inside that shop's own `centerId` namespace

Both endpoints live in `backend/controllers/mqttAuthController.js` — no
broker-side password/ACL files exist at all anymore.
