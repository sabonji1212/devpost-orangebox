# Orangebox

**Most aircraft in the world have no black box. Orangebox gives every passenger phone a software one.**

A #BuildHybridAI entry built on Firebase AI Logic hybrid inference. During an aircraft emergency, passenger phones detect the incident on-device, record what happened to each person, copy their records to each other so the data survives if a phone is destroyed, and sync to the cloud whenever any connection appears. In the cloud, a larger model merges every phone into one picture for rescuers and investigators.

> All aircraft, flight, passenger and sensor data in this project is simulated. Orangebox is a research prototype and an additional evidence layer. It does not replace certified flight recorders (FDR/CVR), and it is not a certified safety system.

## The problem

- Many small aircraft, helicopters and air-ambulance flights carry no crash-hardened recorder. After an accident there may be almost nothing to learn from.
- Even on airliners, certified recorders say little about the cabin: who is injured, where they are, who needs help first.
- Phones are everywhere, but any one phone can be destroyed or offline.

## How it works

| Phase | Phone (on-device, Gemini Nano) | Cabin gateway (simulated) | Cloud (Firebase + Gemini) |
|---|---|---|---|
| Boarding | Passenger opts in, seat is linked | Registers signed apps only | Auth, App Check |
| Cruise | Logs sensor summaries, seals them in a hash chain | Standby, strict input rules | Nothing is sent |
| Incident | Model judges sensor features: impact, turbulence, drop | Opens intake for signed messages | Remote Config supplies thresholds |
| Survival | Passenger check-in turned into a structured status, copied to nearby phones | Append-only evidence store | Sync whenever any link exists |
| Analysis | | | Seat map, rescue priority, evidence-based hypotheses, integrity checks |

Survival comes from redundancy instead of armor: a destroyed phone's records often live on several neighbors.

## Why hybrid inference

- **No signal during the emergency.** The incident detector and check-in structuring must work offline, so they run on-device with Gemini Nano.
- **Heavy reconstruction needs a bigger model.** Merging many phones, ranking rescue priority and proposing hypotheses with cited evidence run in the cloud.
- **Not every phone has a local model.** Firebase AI Logic falls back to the cloud model automatically, so the app works on every device.
- The UI shows a badge on every result: "On-device" or "Cloud".

## Firebase products used

| Product | Role |
|---|---|
| Firebase AI Logic (hybrid inference) | Routes prompts to Gemini Nano or the cloud model |
| App Check | Protects cloud calls (debug tokens used in this submission) |
| Authentication | Ties each device to a signed-in identity and a role |
| Cloud Firestore | Offline persistence, append-only evidence records, seat map |
| Remote Config | Detection thresholds and feature flags without an app update |
| Cloud Storage for Firebase | Optional opt-in photos and audio |

## Trust and privacy design

- Opt-in at boarding. Nothing leaves the phone in normal flight.
- Records are hash-chained and signed, and Firestore rules allow create only, so history cannot be rewritten.
- Passenger identity is stored apart from evidence and readable only by rescue or investigator roles after an incident.
- Security comes from App Check, Auth, rules and encryption. The AI checks integrity and flags anomalies, but is not the security layer.
- The AI never states a cause as certain. It proposes hypotheses with cited evidence. People decide.

## What is simulated

- The aircraft and its telemetry
- The cabin gateway and hardened core (a reference design, not certified hardware)
- Phone-to-phone replication in the demo
- All passengers and voices

## Repository contents

- `src/`: React + TypeScript + Vite web prototype (hash chain + ECDSA P-256 crypto, P2P replication bus, simulated hardened gateway, Firebase AI Logic hybrid inference, cabin seat UI & Cloud Analyst view)
- `tests/`: Vitest unit & `PROMPTS.md` checklist tests
- `DATA_MODEL.md`: record format, hash chain, Firestore layout, Remote Config keys
- `PROMPTS.md`: model prompts, JSON schemas, hybrid inference code sketch
- `firestore.rules`: append-only security rules sketch
- `remote_config.json`: Remote Config template matching `DATA_MODEL.md`
- `LICENSE`: Apache-2.0

## Run it

1. Install dependencies (Node.js 20+):
   ```bash
   npm install
   ```
2. Optional — connect a real Firebase project:
   - Enable **Firebase AI Logic**, **App Check**, **Authentication** (Anonymous sign-in), **Cloud Firestore**, and **Remote Config**.
   - Provision Firebase AI Logic: `npx -y firebase-tools@latest init ailogic`
   - Copy `.env.example` to `.env.local` and fill in your Firebase web config and App Check debug token.
   - Without `.env.local`, Orangebox automatically runs in **Local Simulation Mode** with real Web Crypto SHA-256 hash chaining, ECDSA P-256 signatures, P2P replication, and deterministic hybrid AI schema fallbacks.
3. Run the verification suite and build:
   ```bash
   npm test
   npm run build
   ```
4. Start the app:
   ```bash
   npm run dev
   ```
5. Walk through the demo in the UI:
   - Keep **Airplane Mode: ON**, click **1. Log Cruise Window** (verifies pre-filter skips AI and nothing leaves phones).
   - Click **Test Turbulence** and **Test Dropped Phone** (verifies only real impacts trigger).
   - Click **2. Simulate Impact**, select Seat `14C` (`dev_7f3a`), submit a check-in, then click **Destroy phone**.
   - Click **3. Reconnect & Run Cloud Analyst** to see Seat `14C` recovered with `recoveredFromNeighbor: true`, rescue priority, and evidence-cited hypotheses.

## Demo video outline (3 minutes)

1. 0:00 to 0:25: the problem, most aircraft have no recorder
2. 0:25 to 1:10: several phones in seat view, airplane mode on, simulate an impact, Nano detects it on-device
3. 1:10 to 1:50: check-in, then destroy one phone and show its seat recovered from neighbors
4. 1:50 to 2:35: reconnect, cloud report with seat map, rescue priority and hypotheses
5. 2:35 to 3:00: architecture and Firebase products

## License

Apache-2.0
