# JARVIS 3.0 PWA Deployment

JARVIS is a full-stack PWA: the React/Vite client is served by the Express/Bun server, which also provides the AI and integration API routes. Deploy the container rather than uploading only the static `dist/` directory; a static-only host will not provide the `/api/*` backend.

## Build and run locally

```bash
docker build -t jarvis-3 .
docker run --rm -p 3000:3000 \
  -e GEMINI_API_KEY="$GEMINI_API_KEY" \
  -e GOOGLE_MAPS_API_KEY="$GOOGLE_MAPS_API_KEY" \
  -e HOME_ASSISTANT_URL="$HOME_ASSISTANT_URL" \
  -e HOME_ASSISTANT_TOKEN="$HOME_ASSISTANT_TOKEN" \
  jarvis-3
```

Open `http://localhost:3000`. The health endpoint is `/health`.

## Required and optional environment variables

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Required for cloud AI, planning, research, vision and neural speech features |
| `GOOGLE_MAPS_API_KEY` | Optional server-side Maps/geocoding integrations |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional browser Maps SDK key; restrict it to the deployed web origin and required APIs |
| `HOME_ASSISTANT_URL` | Optional Home Assistant server URL |
| `HOME_ASSISTANT_TOKEN` | Optional Home Assistant long-lived access token |

Set secrets in the hosting provider's secret/environment-variable manager. Do not commit real keys, tokens, OAuth client secrets, or production credentials to Git.

## Production hosting checklist

1. Use a container host that supports persistent HTTPS endpoints and WebSocket/SSE responses.
2. Set the variables above in the host's secret manager; never bake them into the image.
3. Configure the host to listen on the supplied `PORT` (default 3000).
4. Set a custom HTTPS domain. Service-worker installation requires a secure context outside localhost.
5. Configure Google OAuth authorized origins and redirect URIs for the final domain.
6. Review Firebase Authentication authorized domains and deploy the Firestore rules in `firestore.rules`.
7. Restrict browser Maps keys by HTTP referrer and server Maps keys by server IP/API scope.
8. Test sign-in, chat, streaming, local model download, memory sync, and every external integration on the deployed origin.

## Capability boundaries

- Offline Gemma runs in the browser using WebGPU/WASM and requires the model to be downloaded on each device.
- Browser speech recognition and notifications depend on browser support and permission. A PWA cannot guarantee an always-listening wake word while suspended or closed.
- Native Android actions require a separately installed and paired Android companion/bridge. The in-browser virtual console is a simulator and must not be treated as a real phone-control result.
- Smart-home controls require a reachable Home Assistant instance and valid credentials. The demo device workspace is not a live device inventory.
- Gmail, Calendar and Drive actions require Google sign-in with the requested scopes. Outbound actions must remain behind explicit user confirmation.
- Browser-local workspace data does not automatically synchronize between devices. Only data explicitly wired to the authenticated Firestore sync path is cloud-synchronized.

A successful image build verifies compilation and packaging only; it does not certify OAuth, AI provider credentials, Firebase rules, Home Assistant connectivity, or real Android bridge operation.
