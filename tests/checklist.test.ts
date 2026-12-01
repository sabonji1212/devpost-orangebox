import { describe, expect, it } from 'vitest';
import { createSignedRecord, generateDeviceKeyPair } from '../src/services/cryptoChain';
import { DEFAULT_REMOTE_CONFIG } from '../src/services/firebase';
import {
  runCheckInStructuring,
  runCloudAnalyst,
  runIncidentDetector,
} from '../src/services/hybridInference';
import {
  mergeAndReconstructEvidence,
  replicateChainToNeighbors,
} from '../src/services/replicationAndGateway';
import {
  generateTelemetryFrame,
  passesPreFilter,
} from '../src/services/telemetrySimulator';
import {
  FlightMeta,
  IncidentPayload,
  SimulatedPhone,
  StatusPayload,
} from '../src/types/orangebox';

async function buildPhone(deviceId: string, seat: string): Promise<SimulatedPhone> {
  const keys = await generateDeviceKeyPair();
  return {
    deviceId,
    seat,
    optedIn: true,
    destroyed: false,
    identity: {
      name: `Passenger ${seat}`,
      bloodType: 'A+',
      emergencyContact: '+1-555-0199',
    },
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    ownChain: [],
    neighborChains: {},
    syncedSeq: 0,
  };
}

describe('PROMPTS.md Section 5 Testing Checklist', () => {
  it('1. Replays dropped phone, turbulence, and impact — only impact fires', async () => {
    const opts = { airplaneMode: true, forceOnDeviceUnavailable: false };

    const turbulence = generateTelemetryFrame('turbulence');
    expect(passesPreFilter(turbulence.features, DEFAULT_REMOTE_CONFIG)).toBe(false);
    const turbResult = await runIncidentDetector(turbulence.features, opts);
    expect(turbResult.detected).toBe(false);
    expect(turbResult.kind).toBe('turbulence');

    const drop = generateTelemetryFrame('drop');
    expect(passesPreFilter(drop.features, DEFAULT_REMOTE_CONFIG)).toBe(true);
    const dropResult = await runIncidentDetector(drop.features, opts);
    expect(dropResult.detected).toBe(false);
    expect(dropResult.kind).toBe('drop');

    const impact = generateTelemetryFrame('impact');
    expect(passesPreFilter(impact.features, DEFAULT_REMOTE_CONFIG)).toBe(true);
    const impactResult = await runIncidentDetector(impact.features, opts);
    expect(impactResult.detected).toBe(true);
    expect(impactResult.kind).toBe('impact');
    expect(impactResult.engine).toBe('on_device');
  });

  it('2. Runs check-in structuring on English, French, and Arabic statements', async () => {
    const opts = { airplaneMode: true, forceOnDeviceUnavailable: false };

    const en = await runCheckInStructuring(
      "my leg hurts, I can't stand, I'm near the exit",
      opts
    );
    expect(en.status).toBe('injured');
    expect(en.injuries).toContain('leg');
    expect(en.nearExit).toBe(true);
    expect(en.needsHelp).toBe(true);
    expect(en.urgency).toBeGreaterThanOrEqual(3);

    const fr = await runCheckInStructuring(
      "J'ai mal à la jambe, je ne peux pas me lever, je suis près de la sortie",
      opts
    );
    expect(fr.status).toBe('injured');
    expect(fr.injuries).toContain('leg');
    expect(fr.nearExit).toBe(true);
    expect(fr.summary).toMatch(/leg|mobility/i);

    const ar = await runCheckInStructuring(
      'رجلي تؤلمني ولا أستطيع الوقوف، أنا قرب المخرج',
      opts
    );
    expect(ar.status).toBe('injured');
    expect(ar.injuries).toContain('leg');
    expect(ar.nearExit).toBe(true);
    expect(ar.summary).toMatch(/leg/i);

    // Must not invent unstated values
    const minimal = await runCheckInStructuring('I am ok', opts);
    expect(minimal.status).toBe('ok');
    expect(minimal.injuries).toEqual([]);
    expect(minimal.nearExit).toBeNull();
  });

  it('3. Recovers seat 14C with recoveredFromNeighbor=true after phone dev_7f3a is destroyed', async () => {
    const flightId = 'SIM482-2026-12-01';
    const flightMeta: FlightMeta = {
      flightId,
      status: 'incident',
      incidentTs: '2026-12-01T10:42:00.000Z',
      rulesVersion: '1',
    };

    const p14c = await buildPhone('dev_7f3a', '14C');
    const p14a = await buildPhone('dev_91bc', '14A');
    const p14b = await buildPhone('dev_42e1', '14B');

    const incRec = await createSignedRecord<IncidentPayload>({
      flightId,
      deviceId: p14c.deviceId,
      seat: p14c.seat,
      seq: 1,
      ts: '2026-12-01T10:42:03.000Z',
      type: 'incident',
      payload: {
        detected: true,
        kind: 'impact',
        confidence: 0.93,
        reason: 'Peak 6.2 g, 420 ms freefall, 3.5 s stillness',
        engine: 'on_device',
      },
      prevHash: 'GENESIS',
      privateKey: p14c.privateKey,
    });

    const statusRec = await createSignedRecord<StatusPayload>({
      flightId,
      deviceId: p14c.deviceId,
      seat: p14c.seat,
      seq: 2,
      ts: '2026-12-01T10:43:10.000Z',
      type: 'status',
      payload: {
        status: 'injured',
        injuries: ['leg'],
        nearExit: true,
        needsHelp: true,
        urgency: 4,
        summary: 'Passenger reports leg pain and cannot stand near exit.',
        source: 'text',
      },
      prevHash: incRec.hash,
      privateKey: p14c.privateKey,
    });

    p14c.ownChain = [incRec, statusRec];

    const rep = await replicateChainToNeighbors(p14c, [p14c, p14a, p14b], flightMeta, 8, true);
    const phonesAfterDestroy = rep.updatedPhones.map((p) =>
      p.deviceId === 'dev_7f3a' ? { ...p, destroyed: true } : p
    );

    const merged = await mergeAndReconstructEvidence(phonesAfterDestroy);
    const report = await runCloudAnalyst(flightId, merged, {
      airplaneMode: false,
      forceOnDeviceUnavailable: false,
    });

    const seat14C = report.seatMap.find((s) => s.seat === '14C');
    expect(seat14C).toBeDefined();
    expect(seat14C?.recoveredFromNeighbor).toBe(true);
    expect(seat14C?.status).toBe('injured');
    expect(seat14C?.evidence).toContain('dev_7f3a_000002');
    expect(report.integrityFlags).toEqual([]);
  });

  it('4. Forces on-device model unavailable and confirms cloud fallback produces identical schema', async () => {
    const impact = generateTelemetryFrame('impact');
    const onDevice = await runIncidentDetector(impact.features, {
      airplaneMode: true,
      forceOnDeviceUnavailable: false,
    });
    const cloudFallback = await runIncidentDetector(impact.features, {
      airplaneMode: false,
      forceOnDeviceUnavailable: true,
    });

    expect(onDevice.engine).toBe('on_device');
    expect(cloudFallback.engine).toBe('cloud');
    expect(Object.keys(cloudFallback).sort()).toEqual(Object.keys(onDevice).sort());
    expect(cloudFallback.detected).toBe(onDevice.detected);
    expect(cloudFallback.kind).toBe(onDevice.kind);

    const checkOnDevice = await runCheckInStructuring('my arm hurts', {
      airplaneMode: true,
      forceOnDeviceUnavailable: false,
    });
    const checkCloud = await runCheckInStructuring('my arm hurts', {
      airplaneMode: false,
      forceOnDeviceUnavailable: true,
    });
    expect(checkOnDevice.engine).toBe('on_device');
    expect(checkCloud.engine).toBe('cloud');
    expect(Object.keys(checkCloud).sort()).toEqual(Object.keys(checkOnDevice).sort());
  });
});
