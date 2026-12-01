import {
  AI,
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  Schema,
} from 'firebase/ai';
import {
  CheckInStatusResponse,
  CheckInStatusResult,
  CloudAnalystReport,
  CloudAnalystResponse,
  EngineSource,
  GapCheckResponse,
  GapCheckResult,
  IncidentDetectorResponse,
  IncidentDetectorResult,
  MergedEvidence,
  OrangeboxRecord,
  PassengerStatusCode,
  SensorFeatures,
  StatusPayload,
} from '../types/orangebox';
import { DEFAULT_REMOTE_CONFIG, getFirebaseApp, isFirebaseConfigured } from './firebase';

let cachedAI: AI | null = null;

function getAIService(): AI | null {
  if (!isFirebaseConfigured) return null;
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAI) {
    cachedAI = getAI(app, {
      backend: new GoogleAIBackend(),
      useLimitedUseAppCheckTokens: true,
    });
  }
  return cachedAI;
}

export interface HybridRuntimeOptions {
  airplaneMode: boolean;
  forceOnDeviceUnavailable: boolean;
  cloudModel?: string;
}

// ---------- Prompt builders matching PROMPTS.md verbatim ----------

export function buildDetectorPrompt(features: SensorFeatures): string {
  return `You judge whether phone sensor features show a real aircraft emergency impact.
Use only the numbers given. Do not guess beyond them.

Kinds:
- impact: a sudden high-g event followed by abrupt change or stillness
- turbulence: repeated moderate g swings, no stillness after, no freefall
- drop: short freefall and a single spike, typical of a dropped phone
- decompression: a sharp pressure change
- none: nothing unusual

Return only JSON matching the schema. Keep "reason" under 25 words and mention the numbers you used.

Features:
${JSON.stringify(features, null, 2)}`;
}

export function buildCheckInPrompt(transcript: string): string {
  return `Turn a passenger's short emergency statement into a structured status.
Rules:
- Use only what the person said. If something is not stated, use null. Never invent injuries.
- Statements may be in any language. Keep "summary" in English.
- urgency is 1 (fine) to 5 (life-threatening) based only on what was said.

Statement:
"""${transcript}"""`;
}

export function buildGapCheckPrompt(status: CheckInStatusResponse): string {
  return `Given this structured status, list at most two short follow-up questions that would most help rescuers.
Ask only about missing items among: location in cabin, ability to move, bleeding, others nearby needing help.
Return only JSON: {"questions": ["...", "..."]}

Status:
${JSON.stringify(status, null, 2)}`;
}

export function buildCloudAnalystPrompt(
  records: OrangeboxRecord[],
  integrityFlags: string[]
): string {
  const compactRecords = records.map((r) => ({
    recordId: r.recordId,
    deviceId: r.deviceId,
    seat: r.seat,
    seq: r.seq,
    ts: r.ts,
    type: r.type,
    payload: r.payload,
  }));

  return `You assist rescue coordinators and accident investigators. You do not decide causes.
Using only the records provided:
1. Build a timeline of key events with record ids as sources.
2. Produce a seat map: for each seat, the latest known status, a confidence from 0 to 1, and supporting record ids.
3. Rank seats for rescue priority with a short reason each.
4. List integrity flags: broken hash chains, out-of-order timestamps, or devices whose data conflicts with neighbors.
5. Offer up to 3 hypotheses about what happened. Each needs a likelihood (low, medium, high), supporting record ids, and any contradicting record ids.
6. List missing evidence investigators should look for.
Never state a cause as certain. If evidence is thin, say so. Return only JSON matching the schema.

Verified pre-check integrity flags:
${JSON.stringify(integrityFlags)}

Records:
${JSON.stringify(compactRecords, null, 2)}`;
}

// ---------- Firebase AI Logic Schemas ----------

const detectorSchema = Schema.object({
  properties: {
    detected: Schema.boolean(),
    kind: Schema.enumString({
      enum: ['impact', 'turbulence', 'drop', 'decompression', 'none'],
    }),
    confidence: Schema.number(),
    reason: Schema.string(),
  },
});

const checkInSchema = Schema.object({
  properties: {
    status: Schema.enumString({
      enum: ['ok', 'injured', 'trapped', 'needs_help', 'unknown'],
    }),
    injuries: Schema.array({ items: Schema.string() }),
    nearExit: Schema.boolean({ nullable: true }),
    needsHelp: Schema.boolean({ nullable: true }),
    urgency: Schema.integer(),
    summary: Schema.string(),
  },
});

const gapCheckSchema = Schema.object({
  properties: {
    questions: Schema.array({ items: Schema.string() }),
  },
});

const cloudAnalystSchema = Schema.object({
  properties: {
    timeline: Schema.array({
      items: Schema.object({
        properties: {
          ts: Schema.string(),
          event: Schema.string(),
          sources: Schema.array({ items: Schema.string() }),
        },
      }),
    }),
    seatMap: Schema.array({
      items: Schema.object({
        properties: {
          seat: Schema.string(),
          status: Schema.enumString({
            enum: ['ok', 'injured', 'trapped', 'needs_help', 'unknown'],
          }),
          confidence: Schema.number(),
          sources: Schema.array({ items: Schema.string() }),
        },
      }),
    }),
    rescuePriority: Schema.array({
      items: Schema.object({
        properties: {
          rank: Schema.integer(),
          seat: Schema.string(),
          reason: Schema.string(),
        },
      }),
    }),
    integrityFlags: Schema.array({ items: Schema.string() }),
    hypotheses: Schema.array({
      items: Schema.object({
        properties: {
          label: Schema.string(),
          likelihood: Schema.enumString({ enum: ['low', 'medium', 'high'] }),
          supporting: Schema.array({ items: Schema.string() }),
          contradicting: Schema.array({ items: Schema.string() }),
        },
      }),
    }),
    missingEvidence: Schema.array({ items: Schema.string() }),
  },
});

function mapSdkEngine(source?: InferenceSource): EngineSource {
  return source === InferenceSource.ON_DEVICE ? 'on_device' : 'cloud';
}

export async function detectChromeOnDeviceAI(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    if (w.LanguageModel && typeof w.LanguageModel.availability === 'function') {
      const avail = await w.LanguageModel.availability();
      return avail === 'available' || avail === 'readily';
    }
    if (w.ai?.languageModel && typeof w.ai.languageModel.capabilities === 'function') {
      const caps = await w.ai.languageModel.capabilities();
      return caps?.available === 'readily' || caps?.available === 'available';
    }
  } catch {
    return false;
  }
  return false;
}

// ---------- Deterministic local fallback simulators (used only when unconfigured or offline without Nano) ----------

export function simulateIncidentDetector(
  features: SensorFeatures,
  engine: EngineSource
): IncidentDetectorResult {
  if (Math.abs(features.pressureDeltaHpa) >= 5.0) {
    return {
      detected: true,
      kind: 'decompression',
      confidence: 0.89,
      reason: `Sharp ${features.pressureDeltaHpa} hPa pressure change with ${features.peakG} g indicates rapid cabin decompression.`,
      engine,
      simulated: true,
      latencyMs: engine === 'on_device' ? 42 : 240,
    };
  }

  if (
    features.peakG >= 5.0 &&
    features.freefallMs >= 300 &&
    features.stillnessAfterMs >= 1500 &&
    !features.phoneHeldInHand
  ) {
    return {
      detected: true,
      kind: 'impact',
      confidence: 0.93,
      reason: `Peak ${features.peakG} g, ${features.freefallMs} ms freefall, then ${(
        features.stillnessAfterMs / 1000
      ).toFixed(1)} s stillness matches impact.`,
      engine,
      simulated: true,
      latencyMs: engine === 'on_device' ? 38 : 220,
    };
  }

  if (
    features.freefallMs > 0 &&
    features.freefallMs < 350 &&
    features.peakG >= 3.5 &&
    (features.phoneHeldInHand || features.stillnessAfterMs < 1500)
  ) {
    return {
      detected: false,
      kind: 'drop',
      confidence: 0.88,
      reason: `Short ${features.freefallMs} ms freefall and ${features.peakG} g spike (${features.stillnessAfterMs} ms stillness) matches dropped phone.`,
      engine,
      simulated: true,
      latencyMs: engine === 'on_device' ? 35 : 210,
    };
  }

  if (features.peakG >= 1.7 && features.freefallMs === 0 && features.stillnessAfterMs < 500) {
    return {
      detected: false,
      kind: 'turbulence',
      confidence: 0.86,
      reason: `Peak ${features.peakG} g, ${features.freefallMs} ms freefall, 0 s stillness matches moderate turbulence.`,
      engine,
      simulated: true,
      latencyMs: engine === 'on_device' ? 31 : 195,
    };
  }

  return {
    detected: false,
    kind: 'none',
    confidence: 0.95,
    reason: `Peak ${features.peakG} g and ${features.freefallMs} ms freefall within normal cruise bounds.`,
    engine,
    simulated: true,
    latencyMs: engine === 'on_device' ? 28 : 180,
  };
}

export function simulateCheckInStructuring(
  transcript: string,
  engine: EngineSource
): CheckInStatusResult {
  const lower = transcript.toLowerCase();
  const injuries: string[] = [];

  const injuryMatchers: Array<[RegExp, string]> = [
    [/\b(leg|jambe)\b|رجل|ساق/, 'leg'],
    [/\b(arm|bras)\b|ذراع|يد/, 'arm'],
    [/\b(head|tête|tete)\b|رأس/, 'head'],
    [/\b(chest|poitrine)\b|صدر/, 'chest'],
    [/\b(back|dos)\b|ظهر/, 'back'],
    [/\b(bleed|bleeding|saigne|sang)\b|نزيف|ينزف/, 'bleeding'],
    [/\b(burn|brûl|brul)\b|حرق/, 'burn'],
  ];

  for (const [pattern, label] of injuryMatchers) {
    if (pattern.test(lower)) {
      injuries.push(label);
    }
  }

  let nearExit: boolean | null = null;
  if (
    /\b(near the exit|near exit|by the exit|près de la sortie|pres de la sortie|à côté de la sortie)\b|قرب المخرج|بجانب المخرج|عند المخرج/.test(
      lower
    )
  ) {
    nearExit = true;
  } else if (/\b(far from exit|loin de la sortie)\b|بعيد عن المخرج/.test(lower)) {
    nearExit = false;
  }

  const trapped = /\b(trapped|stuck|pinned|coincé|coince|bloqué|bloque)\b|محاصر|عالق/.test(lower);
  const cannotMove =
    /\b(can't stand|cannot stand|can't walk|can't move|ne peux pas bouger|ne peux pas me lever)\b|لا أستطيع الوقوف|لا أستطيع الحركة/.test(
      lower
    );
  const fine =
    /\b(i'm ok|i am ok|i'm fine|i am fine|no injury|je vais bien|tout va bien|ça va)\b|أنا بخير|بخير/.test(
      lower
    ) && injuries.length === 0 && !trapped && !cannotMove;
  const asksHelp =
    /\b(help|need help|aidez|au secours|besoin d'aide)\b|مساعدة|ساعدوني|أحتاج مساعدة/.test(lower);
  const severe = /\b(severe|heavy|unconscious|can't breathe|étouffe)\b|نزيف حاد|لا أتنفس/.test(lower);

  let status: PassengerStatusCode = 'unknown';
  let needsHelp: boolean | null = null;
  let urgency = 2;

  if (trapped) {
    status = 'trapped';
    needsHelp = true;
    urgency = severe || injuries.includes('bleeding') ? 5 : 4;
  } else if (injuries.length > 0 || cannotMove) {
    status = 'injured';
    needsHelp = true;
    urgency = severe || injuries.includes('bleeding') || injuries.includes('chest') || injuries.includes('head') ? 4 : 3;
  } else if (asksHelp) {
    status = 'needs_help';
    needsHelp = true;
    urgency = 3;
  } else if (fine) {
    status = 'ok';
    needsHelp = false;
    urgency = 1;
  }

  const parts: string[] = [];
  if (status === 'ok') {
    parts.push('Passenger reports being uninjured and okay.');
  } else if (status === 'trapped') {
    parts.push('Passenger reports being trapped.');
  } else if (status === 'injured') {
    parts.push(
      injuries.length > 0
        ? `Passenger reports ${injuries.join(', ')} injury/pain.`
        : 'Passenger reports mobility impairment.'
    );
  } else if (status === 'needs_help') {
    parts.push('Passenger requests assistance.');
  } else {
    parts.push('Passenger status unclear from statement.');
  }

  if (cannotMove) {
    parts.push('Unable to stand or move.');
  }
  if (nearExit === true) {
    parts.push('Located near an exit.');
  }

  return {
    status,
    injuries,
    nearExit,
    needsHelp,
    urgency,
    summary: parts.join(' '),
    engine,
    simulated: true,
    latencyMs: engine === 'on_device' ? 45 : 260,
  };
}

export function simulateGapCheck(
  status: CheckInStatusResponse,
  engine: EngineSource
): GapCheckResult {
  const questions: string[] = [];
  if (status.nearExit === null) {
    questions.push('Are you near an exit or blocked aisle in the cabin?');
  }
  if (status.status !== 'ok' && !status.injuries.includes('bleeding')) {
    questions.push('Is there any active bleeding?');
  }
  if (questions.length < 2 && status.status === 'unknown') {
    questions.push('Are you able to move on your own?');
  }
  if (questions.length < 2) {
    questions.push('Is anyone seated near you unresponsive or needing help?');
  }
  return {
    questions: questions.slice(0, 2),
    engine,
    simulated: true,
  };
}

function buildSeatMapProvenance(
  merged: MergedEvidence,
  aiSeats?: CloudAnalystResponse['seatMap']
): CloudAnalystReport['seatMap'] {
  const bySeat = new Map<
    string,
    {
      deviceIds: string[];
      lastSeenTs: string;
      evidence: Set<string>;
      recoveredFromNeighbor: boolean;
      latestStatus: StatusPayload | null;
      latestIncidentDetected: boolean;
    }
  >();

  for (const [deviceId, info] of Object.entries(merged.deviceStatusById)) {
    const existing = bySeat.get(info.seat) ?? {
      deviceIds: [],
      lastSeenTs: info.lastSeenTs ?? '',
      evidence: new Set<string>(),
      recoveredFromNeighbor: false,
      latestStatus: null,
      latestIncidentDetected: false,
    };
    existing.deviceIds.push(deviceId);
    if (info.lastSeenTs && info.lastSeenTs > existing.lastSeenTs) {
      existing.lastSeenTs = info.lastSeenTs;
    }
    if (info.recoveredFromNeighbor) {
      existing.recoveredFromNeighbor = true;
    }
    for (const id of info.sources) {
      existing.evidence.add(id);
    }
    bySeat.set(info.seat, existing);
  }

  for (const rec of merged.records) {
    const entry = bySeat.get(rec.seat);
    if (!entry) continue;
    if (rec.type === 'status') {
      entry.latestStatus = rec.payload as StatusPayload;
      entry.evidence.add(rec.recordId);
    } else if (rec.type === 'incident' && (rec.payload as { detected?: boolean }).detected) {
      entry.latestIncidentDetected = true;
      entry.evidence.add(rec.recordId);
    } else if (rec.type === 'relay') {
      const relay = rec.payload as { fromDeviceId: string };
      const origin = merged.deviceStatusById[relay.fromDeviceId];
      if (origin && bySeat.has(origin.seat)) {
        bySeat.get(origin.seat)!.evidence.add(rec.recordId);
      }
    }
  }

  const aiBySeat = new Map((aiSeats ?? []).map((s) => [s.seat, s]));
  const result: CloudAnalystReport['seatMap'] = [];

  for (const [seat, prov] of bySeat.entries()) {
    const aiSeat = aiBySeat.get(seat);
    const derivedStatus: PassengerStatusCode =
      aiSeat?.status ?? prov.latestStatus?.status ?? 'unknown';
    const confidence =
      aiSeat?.confidence ??
      (prov.latestStatus ? (prov.recoveredFromNeighbor ? 0.82 : 0.92) : prov.latestIncidentDetected ? 0.55 : 0.3);
    const mergedSources = Array.from(
      new Set([...(aiSeat?.sources ?? []), ...Array.from(prov.evidence)])
    );

    result.push({
      seat,
      status: derivedStatus,
      confidence: Number(confidence.toFixed(2)),
      lastSeenTs: prov.lastSeenTs || new Date().toISOString(),
      evidence: mergedSources,
      sources: mergedSources,
      recoveredFromNeighbor: prov.recoveredFromNeighbor,
    });
  }

  return result.sort((a, b) => a.seat.localeCompare(b.seat));
}

export function simulateCloudAnalyst(
  flightId: string,
  merged: MergedEvidence
): CloudAnalystReport {
  const timeline: CloudAnalystReport['timeline'] = [];
  const incidentRecords = merged.records.filter(
    (r) => r.type === 'incident' && (r.payload as { detected?: boolean }).detected
  );
  const statusRecords = merged.records.filter((r) => r.type === 'status');
  const relayRecords = merged.records.filter((r) => r.type === 'relay');

  if (incidentRecords.length > 0) {
    timeline.push({
      ts: incidentRecords[0].ts,
      event: `On-device impact detected across ${new Set(incidentRecords.map((r) => r.seat)).size} seat(s).`,
      sources: incidentRecords.map((r) => r.recordId),
    });
  }

  if (relayRecords.length > 0) {
    timeline.push({
      ts: relayRecords[0].ts,
      event: `Peer-to-peer neighbor chain replication recorded (${relayRecords.length} relay entries).`,
      sources: relayRecords.slice(0, 6).map((r) => r.recordId),
    });
  }

  for (const sRec of statusRecords) {
    const payload = sRec.payload as StatusPayload;
    timeline.push({
      ts: sRec.ts,
      event: `Seat ${sRec.seat} check-in: ${payload.status} (urgency ${payload.urgency}/5) — ${payload.summary}`,
      sources: [sRec.recordId],
    });
  }

  timeline.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

  const seatMap = buildSeatMapProvenance(merged);

  const urgencyWeight: Record<PassengerStatusCode, number> = {
    trapped: 5,
    injured: 4,
    needs_help: 3,
    unknown: 2,
    ok: 1,
  };

  const latestStatusBySeat = new Map<string, StatusPayload>();
  for (const r of statusRecords) {
    latestStatusBySeat.set(r.seat, r.payload as StatusPayload);
  }

  const prioritized = [...seatMap].sort((a, b) => {
    const uA = latestStatusBySeat.get(a.seat)?.urgency ?? urgencyWeight[a.status];
    const uB = latestStatusBySeat.get(b.seat)?.urgency ?? urgencyWeight[b.status];
    if (uB !== uA) return uB - uA;
    if (a.recoveredFromNeighbor !== b.recoveredFromNeighbor) {
      return a.recoveredFromNeighbor ? -1 : 1;
    }
    return a.seat.localeCompare(b.seat);
  });

  const rescuePriority = prioritized.map((entry, idx) => {
    const st = latestStatusBySeat.get(entry.seat);
    const recoveredNote = entry.recoveredFromNeighbor
      ? ' (recovered from neighbor copies after device loss)'
      : '';
    return {
      rank: idx + 1,
      seat: entry.seat,
      reason: st
        ? `${st.status.toUpperCase()} — urgency ${st.urgency}/5: ${st.summary}${recoveredNote}`
        : `Status ${entry.status.toUpperCase()}${recoveredNote}`,
    };
  });

  const hypotheses: CloudAnalystReport['hypotheses'] = [];
  if (incidentRecords.length > 0) {
    hypotheses.push({
      label: 'Sudden high-G impact event followed by cabin immobilization',
      likelihood: incidentRecords.length >= 2 ? 'high' : 'medium',
      supporting: incidentRecords.map((r) => r.recordId),
      contradicting: [],
    });
  } else {
    hypotheses.push({
      label: 'Insufficient multi-device impact telemetry to characterize incident dynamics',
      likelihood: 'low',
      supporting: merged.records.slice(0, 3).map((r) => r.recordId),
      contradicting: [],
    });
  }

  const decompressionRecords = merged.records.filter(
    (r) =>
      r.type === 'incident' &&
      (r.payload as { kind?: string }).kind === 'decompression'
  );
  if (decompressionRecords.length > 0) {
    hypotheses.push({
      label: 'Rapid cabin pressure loss preceding emergency landing',
      likelihood: 'medium',
      supporting: decompressionRecords.map((r) => r.recordId),
      contradicting: [],
    });
  }

  const missingEvidence: string[] = [];
  const unknownSeats = seatMap.filter((s) => s.status === 'unknown').map((s) => s.seat);
  if (unknownSeats.length > 0) {
    missingEvidence.push(`No passenger check-in status recorded for seat(s): ${unknownSeats.join(', ')}.`);
  }
  const destroyedDevices = Object.entries(merged.deviceStatusById)
    .filter(([, v]) => v.destroyed)
    .map(([id, v]) => `${id} (seat ${v.seat})`);
  if (destroyedDevices.length > 0) {
    missingEvidence.push(
      `Direct device storage unavailable for destroyed phone(s): ${destroyedDevices.join(', ')}; verify physical cabin inspection.`
    );
  }
  missingEvidence.push('Certified FDR/CVR telemetry and external airframe inspection (simulated prototype has no certified FDR).');

  return {
    reportId: `rep_${Date.now()}`,
    flightId,
    generatedAt: new Date().toISOString(),
    engine: 'cloud',
    simulated: true,
    timeline,
    seatMap,
    rescuePriority,
    integrityFlags: merged.integrityFlags,
    hypotheses,
    missingEvidence,
  };
}

// ---------- Hybrid Inference Public Entrypoints ----------

export async function runIncidentDetector(
  features: SensorFeatures,
  options: HybridRuntimeOptions
): Promise<IncidentDetectorResult> {
  const ai = getAIService();
  const cloudModel = options.cloudModel || DEFAULT_REMOTE_CONFIG.cloud_model;
  const hasChromeNano = await detectChromeOnDeviceAI();

  if (options.airplaneMode && !hasChromeNano) {
    return simulateIncidentDetector(features, 'on_device');
  }

  if (ai && (!options.airplaneMode || hasChromeNano)) {
    try {
      const mode = options.forceOnDeviceUnavailable
        ? InferenceMode.ONLY_IN_CLOUD
        : InferenceMode.PREFER_ON_DEVICE;

      const model =
        mode === InferenceMode.ONLY_IN_CLOUD
          ? getGenerativeModel(ai, {
              mode: InferenceMode.ONLY_IN_CLOUD,
              model: cloudModel,
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: detectorSchema,
                temperature: 0.1,
              },
            })
          : getGenerativeModel(ai, {
              mode: InferenceMode.PREFER_ON_DEVICE,
              inCloudParams: {
                model: cloudModel,
                generationConfig: {
                  responseMimeType: 'application/json',
                  responseSchema: detectorSchema,
                  temperature: 0.1,
                },
              },
              onDeviceParams: {},
            });

      const t0 = performance.now();
      const result = await model.generateContent(buildDetectorPrompt(features));
      const parsed = JSON.parse(result.response.text()) as IncidentDetectorResponse;
      const engine = options.forceOnDeviceUnavailable
        ? 'cloud'
        : mapSdkEngine(result.response.inferenceSource);

      return {
        ...parsed,
        engine,
        simulated: false,
        latencyMs: Math.round(performance.now() - t0),
      };
    } catch (err) {
      console.warn('[Orangebox HybridAI] Detector falling back to deterministic simulator:', err);
    }
  }

  const fallbackEngine: EngineSource = options.forceOnDeviceUnavailable ? 'cloud' : 'on_device';
  return simulateIncidentDetector(features, fallbackEngine);
}

export async function runCheckInStructuring(
  transcript: string,
  options: HybridRuntimeOptions
): Promise<CheckInStatusResult> {
  const ai = getAIService();
  const cloudModel = options.cloudModel || DEFAULT_REMOTE_CONFIG.cloud_model;
  const hasChromeNano = await detectChromeOnDeviceAI();

  if (options.airplaneMode && !hasChromeNano) {
    return simulateCheckInStructuring(transcript, 'on_device');
  }

  if (ai && (!options.airplaneMode || hasChromeNano)) {
    try {
      const mode = options.forceOnDeviceUnavailable
        ? InferenceMode.ONLY_IN_CLOUD
        : InferenceMode.PREFER_ON_DEVICE;

      const model =
        mode === InferenceMode.ONLY_IN_CLOUD
          ? getGenerativeModel(ai, {
              mode: InferenceMode.ONLY_IN_CLOUD,
              model: cloudModel,
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: checkInSchema,
                temperature: 0.1,
              },
            })
          : getGenerativeModel(ai, {
              mode: InferenceMode.PREFER_ON_DEVICE,
              inCloudParams: {
                model: cloudModel,
                generationConfig: {
                  responseMimeType: 'application/json',
                  responseSchema: checkInSchema,
                  temperature: 0.1,
                },
              },
              onDeviceParams: {},
            });

      const t0 = performance.now();
      const result = await model.generateContent(buildCheckInPrompt(transcript));
      const parsed = JSON.parse(result.response.text()) as CheckInStatusResponse;
      const engine = options.forceOnDeviceUnavailable
        ? 'cloud'
        : mapSdkEngine(result.response.inferenceSource);

      return {
        ...parsed,
        engine,
        simulated: false,
        latencyMs: Math.round(performance.now() - t0),
      };
    } catch (err) {
      console.warn('[Orangebox HybridAI] Check-in falling back to deterministic simulator:', err);
    }
  }

  const fallbackEngine: EngineSource = options.forceOnDeviceUnavailable ? 'cloud' : 'on_device';
  return simulateCheckInStructuring(transcript, fallbackEngine);
}

export async function runGapCheck(
  status: CheckInStatusResponse,
  options: HybridRuntimeOptions
): Promise<GapCheckResult> {
  const ai = getAIService();
  const cloudModel = options.cloudModel || DEFAULT_REMOTE_CONFIG.cloud_model;
  const hasChromeNano = await detectChromeOnDeviceAI();

  if (options.airplaneMode && !hasChromeNano) {
    return simulateGapCheck(status, 'on_device');
  }

  if (ai && (!options.airplaneMode || hasChromeNano)) {
    try {
      const mode = options.forceOnDeviceUnavailable
        ? InferenceMode.ONLY_IN_CLOUD
        : InferenceMode.PREFER_ON_DEVICE;

      const model =
        mode === InferenceMode.ONLY_IN_CLOUD
          ? getGenerativeModel(ai, {
              mode: InferenceMode.ONLY_IN_CLOUD,
              model: cloudModel,
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: gapCheckSchema,
                temperature: 0.2,
              },
            })
          : getGenerativeModel(ai, {
              mode: InferenceMode.PREFER_ON_DEVICE,
              inCloudParams: {
                model: cloudModel,
                generationConfig: {
                  responseMimeType: 'application/json',
                  responseSchema: gapCheckSchema,
                  temperature: 0.2,
                },
              },
              onDeviceParams: {},
            });

      const result = await model.generateContent(buildGapCheckPrompt(status));
      const parsed = JSON.parse(result.response.text()) as GapCheckResponse;
      const engine = options.forceOnDeviceUnavailable
        ? 'cloud'
        : mapSdkEngine(result.response.inferenceSource);

      return {
        questions: (parsed.questions ?? []).slice(0, 2),
        engine,
        simulated: false,
      };
    } catch {
      // Fall through to deterministic gap check
    }
  }

  const fallbackEngine: EngineSource = options.forceOnDeviceUnavailable ? 'cloud' : 'on_device';
  return simulateGapCheck(status, fallbackEngine);
}

export async function runCloudAnalyst(
  flightId: string,
  merged: MergedEvidence,
  options: HybridRuntimeOptions
): Promise<CloudAnalystReport> {
  if (options.airplaneMode) {
    throw new Error('Reconnect from Airplane Mode to run the Cloud Analyst.');
  }

  const ai = getAIService();
  const cloudModel = options.cloudModel || DEFAULT_REMOTE_CONFIG.cloud_model;

  if (ai) {
    try {
      const model = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        model: cloudModel,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: cloudAnalystSchema,
          temperature: 0.2,
        },
      });

      const result = await model.generateContent(
        buildCloudAnalystPrompt(merged.records, merged.integrityFlags)
      );
      const parsed = JSON.parse(result.response.text()) as CloudAnalystResponse;
      const enrichedSeatMap = buildSeatMapProvenance(merged, parsed.seatMap);

      return {
        reportId: `rep_${Date.now()}`,
        flightId,
        generatedAt: new Date().toISOString(),
        engine: 'cloud',
        simulated: false,
        timeline: parsed.timeline ?? [],
        seatMap: enrichedSeatMap,
        rescuePriority: parsed.rescuePriority ?? [],
        integrityFlags: Array.from(
          new Set([...merged.integrityFlags, ...(parsed.integrityFlags ?? [])])
        ),
        hypotheses: (parsed.hypotheses ?? []).slice(0, 3),
        missingEvidence: parsed.missingEvidence ?? [],
      };
    } catch (err) {
      console.warn('[Orangebox CloudAnalyst] Falling back to deterministic cloud synthesizer:', err);
    }
  }

  return simulateCloudAnalyst(flightId, merged);
}
