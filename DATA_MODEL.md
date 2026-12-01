# Orangebox data model

All flight, passenger and aircraft data in this project is simulated.

## 1. Principles

- Every phone writes its own record chain locally first. The cloud is a bonus, never a requirement.
- Records are append-only and hash-chained, so edits are detectable.
- Raw sensor streams stay on the phone. Only compact summaries are sealed and shared.
- Identity is stored separately from evidence and released only to authorized roles after an incident.

## 2. Record (one entry in a phone's chain)

```json
{
  "recordId": "dev_7f3a_000042",
  "flightId": "SIM482-2026-11-24",
  "deviceId": "dev_7f3a",
  "seat": "14C",
  "seq": 42,
  "ts": "2026-11-24T10:42:03.120Z",
  "type": "sensor_summary",
  "payload": {},
  "prevHash": "a91f...c3",
  "hash": "7be2...19",
  "sig": "base64 signature of hash by the device key"
}
```

Hash rule: `hash = SHA-256(prevHash + "|" + seq + "|" + ts + "|" + type + "|" + canonicalJson(payload))`

`canonicalJson` means keys sorted, no whitespace. The first record in a chain uses `prevHash = "GENESIS"`.

### Record types and payloads

| type | payload |
|---|---|
| `sensor_summary` | `{ "windowMs": 1000, "peakG": 1.1, "meanG": 1.0, "gyroPeakDps": 12, "pressureDeltaHpa": 0.0, "freefallMs": 0 }` |
| `incident` | `{ "detected": true, "kind": "impact", "confidence": 0.93, "reason": "string", "engine": "on_device" }` |
| `status` | `{ "status": "injured", "injuries": ["leg"], "nearExit": true, "needsHelp": true, "urgency": 4, "summary": "string", "source": "voice" }` |
| `note` | `{ "text": "string", "mediaRef": null }` |
| `relay` | `{ "fromDeviceId": "dev_91bc", "records": 12, "lastHash": "string" }` |

`engine` is `on_device` or `cloud`. Show it in the UI as a badge.

## 3. Firestore layout

```
flights/{flightId}
  meta                      { status: "normal" | "incident", incidentTs, rulesVersion }
flights/{flightId}/devices/{deviceId}
                            { ownerUid, seat, publicKey, lastSeq, lastHash, lastSeenTs }
flights/{flightId}/records/{recordId}
                            record as above, create-only
flights/{flightId}/identities/{deviceId}
                            { name, bloodType, emergencyContact }   // role-restricted
flights/{flightId}/reports/{reportId}
                            cloud analysis output, see PROMPTS.md section 4
```

Cloud Storage for Firebase (optional, opt-in only):
`flights/{flightId}/media/{deviceId}/{recordId}.jpg|.m4a`

## 4. Replication between phones

Each phone keeps, besides its own chain, the latest chain segments of up to N neighbors (default 8).

- Message: `{ deviceId, fromSeq, toSeq, records[], sig }`
- A receiver verifies hashes and signatures before storing. Invalid chains are dropped.
- A `relay` record notes what was received, so the chain shows who holds whose data.
- Replication starts only when `flights/{flightId}/meta.status` is `incident`, or when the on-device detector fires. Nothing is shared in normal flight.

Prototype note: in the demo, replication can be simulated in-app with a shared in-memory bus plus Firestore offline persistence. State that clearly in the submission.

## 5. Gateway (simulated reference design)

- Accepts only messages of the shapes above, under a size limit, with a valid device signature.
- Writes to a separate append-only store ("hardened core").
- One-way: nothing from phones can trigger any action outside this store.

## 6. Seat map (computed in the cloud)

```json
{
  "seat": "14C",
  "status": "injured",
  "confidence": 0.8,
  "lastSeenTs": "2026-11-24T10:44:10Z",
  "evidence": ["dev_7f3a_000051", "dev_91bc_000020"],
  "recoveredFromNeighbor": true
}
```

`recoveredFromNeighbor` is true when the phone itself is gone and the data came from another device's copy. This is the key demo moment.

## 7. Remote Config keys

| key | default | use |
|---|---|---|
| `impact_peak_g` | 4.0 | pre-filter threshold before the model is asked |
| `freefall_ms` | 300 | pre-filter threshold |
| `window_ms` | 1000 | sensor summary window |
| `replication_fanout` | 8 | neighbors to copy to |
| `enable_voice` | false | voice check-in toggle |
| `rules_version` | "1" | prompt and rule set version |
