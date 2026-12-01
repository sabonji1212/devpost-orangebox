# Orangebox model prompts and formats

All data is simulated. The AI proposes, humans decide. Nothing here is a certified safety system.

Routing: all calls go through Firebase AI Logic with hybrid inference. The on-device model (Gemini Nano) is preferred, and the cloud model is the fallback or the heavy-lifting path.

## 0. Hybrid inference code sketch (Web)

Verify names against the current Firebase AI Logic hybrid inference docs before using, since this feature is new and APIs may change.

```js
import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";

const app = initializeApp(firebaseConfig);
const ai = getAI(app, { backend: new GoogleAIBackend() });

// Prefer on-device Nano. Fall back to the cloud model if no local model exists.
const model = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  inCloudParams: { model: "gemini-3.8-flash" },
});

async function detectIncident(features) {
  const result = await model.generateContent(buildDetectorPrompt(features));
  return JSON.parse(result.response.text());
}
```

Android and iOS use the equivalent hybrid APIs in the Firebase AI Logic SDK for each platform. Show the engine used ("On-device" or "Cloud") as a badge in the UI.

## 1. Incident detector (on-device)

Design: a plain-code pre-filter runs first, using Remote Config thresholds. The model is only asked when a window looks unusual. This keeps battery use low and false alarms down. Normal flight sensor data never goes to the model.

Input features, computed in code over the last 10 seconds:

```json
{
  "peakG": 6.2,
  "meanG": 1.4,
  "freefallMs": 420,
  "gyroPeakDps": 310,
  "pressureDeltaHpa": 0.2,
  "stillnessAfterMs": 3500,
  "phoneHeldInHand": false
}
```

Prompt:

```
You judge whether phone sensor features show a real aircraft emergency impact.
Use only the numbers given. Do not guess beyond them.

Kinds:
- impact: a sudden high-g event followed by abrupt change or stillness
- turbulence: repeated moderate g swings, no stillness after, no freefall
- drop: short freefall and a single spike, typical of a dropped phone
- decompression: a sharp pressure change
- none: nothing unusual

Return only JSON matching the schema. Keep "reason" under 25 words and mention the numbers you used.

Features:
{{features_json}}
```

Output schema:

```json
{
  "type": "object",
  "properties": {
    "detected": { "type": "boolean" },
    "kind": { "type": "string", "enum": ["impact", "turbulence", "drop", "decompression", "none"] },
    "confidence": { "type": "number", "minimum": 0, "maximum": 1 },
    "reason": { "type": "string" }
  },
  "required": ["detected", "kind", "confidence", "reason"]
}
```

Example output:

```json
{
  "detected": true,
  "kind": "impact",
  "confidence": 0.93,
  "reason": "Peak 6.2 g, 420 ms freefall, then 3.5 s stillness: matches an impact, not a dropped phone."
}
```

Safety rule: if two or more neighbor phones report `detected: true` within 3 seconds, treat the incident as confirmed even if this phone's model said no. Do not rely on one device.

## 2. Check-in structuring (on-device, falls back to cloud)

Input: the passenger's spoken or typed line.

Prompt:

```
Turn a passenger's short emergency statement into a structured status.
Rules:
- Use only what the person said. If something is not stated, use null. Never invent injuries.
- Statements may be in any language. Keep "summary" in English.
- urgency is 1 (fine) to 5 (life-threatening) based only on what was said.

Statement:
"""{{transcript}}"""
```

Output schema:

```json
{
  "type": "object",
  "properties": {
    "status": { "type": "string", "enum": ["ok", "injured", "trapped", "needs_help", "unknown"] },
    "injuries": { "type": "array", "items": { "type": "string" } },
    "nearExit": { "type": ["boolean", "null"] },
    "needsHelp": { "type": ["boolean", "null"] },
    "urgency": { "type": "integer", "minimum": 1, "maximum": 5 },
    "summary": { "type": "string" }
  },
  "required": ["status", "injuries", "nearExit", "needsHelp", "urgency", "summary"]
}
```

Example input: "my leg hurts, I can't stand, I'm near the exit"

Example output:

```json
{
  "status": "injured",
  "injuries": ["leg"],
  "nearExit": true,
  "needsHelp": true,
  "urgency": 3,
  "summary": "Passenger reports leg pain, cannot stand, is near an exit."
}
```

## 3. Gap check (on-device, optional)

Prompt:

```
Given this structured status, list at most two short follow-up questions that would most help rescuers.
Ask only about missing items among: location in cabin, ability to move, bleeding, others nearby needing help.
Return only JSON: {"questions": ["...", "..."]}

Status:
{{status_json}}
```

## 4. Cloud analyst (Gemini, after data is merged)

Input: the merged, integrity-checked records from all devices (including those recovered from neighbors), plus simulated aircraft telemetry if present. Pass compact summaries, not raw streams.

Prompt:

```
You assist rescue coordinators and accident investigators. You do not decide causes.
Using only the records provided:
1. Build a timeline of key events with record ids as sources.
2. Produce a seat map: for each seat, the latest known status, a confidence from 0 to 1, and supporting record ids.
3. Rank seats for rescue priority with a short reason each.
4. List integrity flags: broken hash chains, out-of-order timestamps, or devices whose data conflicts with neighbors.
5. Offer up to 3 hypotheses about what happened. Each needs a likelihood (low, medium, high), supporting record ids, and any contradicting record ids.
6. List missing evidence investigators should look for.
Never state a cause as certain. If evidence is thin, say so. Return only JSON matching the schema.

Records:
{{records_json}}
```

Output schema:

```json
{
  "type": "object",
  "properties": {
    "timeline": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "ts": { "type": "string" },
          "event": { "type": "string" },
          "sources": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["ts", "event", "sources"]
      }
    },
    "seatMap": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "seat": { "type": "string" },
          "status": { "type": "string", "enum": ["ok", "injured", "trapped", "needs_help", "unknown"] },
          "confidence": { "type": "number" },
          "sources": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["seat", "status", "confidence", "sources"]
      }
    },
    "rescuePriority": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "rank": { "type": "integer" },
          "seat": { "type": "string" },
          "reason": { "type": "string" }
        },
        "required": ["rank", "seat", "reason"]
      }
    },
    "integrityFlags": { "type": "array", "items": { "type": "string" } },
    "hypotheses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "label": { "type": "string" },
          "likelihood": { "type": "string", "enum": ["low", "medium", "high"] },
          "supporting": { "type": "array", "items": { "type": "string" } },
          "contradicting": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["label", "likelihood", "supporting", "contradicting"]
      }
    },
    "missingEvidence": { "type": "array", "items": { "type": "string" } }
  },
  "required": ["timeline", "seatMap", "rescuePriority", "integrityFlags", "hypotheses", "missingEvidence"]
}
```

## 5. Testing checklist

- Replay a dropped phone, turbulence, and a simulated impact through the detector. Only the impact should fire.
- Run the check-in prompt on statements in English, French and Arabic.
- Run the cloud analyst with one phone removed, and confirm its seat still appears with `recoveredFromNeighbor` data.
- Force the on-device model to be unavailable and confirm the cloud fallback produces the same schema.
