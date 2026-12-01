import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  computeRecordHash,
  createSignedRecord,
  generateDeviceKeyPair,
  verifyChain,
} from '../src/services/cryptoChain';
import {
  HardenedGateway,
  mergeAndReconstructEvidence,
  replicateChainToNeighbors,
  shouldTriggerIncidentFromNeighbors,
} from '../src/services/replicationAndGateway';
import { FlightMeta, SensorSummaryPayload, SimulatedPhone } from '../src/types/orangebox';

async function makeTestPhone(deviceId: string, seat: string): Promise<SimulatedPhone> {
  const keys = await generateDeviceKeyPair();
  return {
    deviceId,
    seat,
    optedIn: true,
    destroyed: false,
    identity: {
      name: `Passenger ${seat}`,
      bloodType: 'O+',
      emergencyContact: '+1-555-0100',
    },
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    ownChain: [],
    neighborChains: {},
    syncedSeq: 0,
  };
}

describe('Orangebox crypto hash chain & replication', () => {
  it('produces deterministic canonicalJson and verifies signed GENESIS chain', async () => {
    expect(canonicalJson({ b: 2, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":2}');

    const phone = await makeTestPhone('dev_7f3a', '14C');
    const r1 = await createSignedRecord<SensorSummaryPayload>({
      flightId: 'SIM482',
      deviceId: phone.deviceId,
      seat: phone.seat,
      seq: 1,
      ts: '2026-12-01T10:00:00.000Z',
      type: 'sensor_summary',
      payload: {
        windowMs: 1000,
        peakG: 1.1,
        meanG: 1.0,
        gyroPeakDps: 12,
        pressureDeltaHpa: 0,
        freefallMs: 0,
      },
      prevHash: 'GENESIS',
      privateKey: phone.privateKey,
    });

    const expectedHash = await computeRecordHash(
      'GENESIS',
      1,
      '2026-12-01T10:00:00.000Z',
      'sensor_summary',
      r1.payload
    );
    expect(r1.hash).toBe(expectedHash);

    const r2 = await createSignedRecord<SensorSummaryPayload>({
      flightId: 'SIM482',
      deviceId: phone.deviceId,
      seat: phone.seat,
      seq: 2,
      ts: '2026-12-01T10:00:01.000Z',
      type: 'sensor_summary',
      payload: {
        windowMs: 1000,
        peakG: 1.2,
        meanG: 1.0,
        gyroPeakDps: 14,
        pressureDeltaHpa: 0,
        freefallMs: 0,
      },
      prevHash: r1.hash,
      privateKey: phone.privateKey,
    });

    const validResult = await verifyChain([r1, r2], phone.publicKey, true);
    expect(validResult.valid).toBe(true);
    expect(validResult.flags).toEqual([]);

    // Tamper payload without re-hashing
    const tamperedR2 = {
      ...r2,
      payload: { ...r2.payload, peakG: 9.9 },
    };
    const invalidResult = await verifyChain([r1, tamperedR2], phone.publicKey, true);
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.flags.some((f) => f.includes('Hash mismatch'))).toBe(true);
  });

  it('does not replicate during normal flight, but replicates during incident', async () => {
    const p1 = await makeTestPhone('dev_7f3a', '14C');
    const p2 = await makeTestPhone('dev_91bc', '14A');
    const p3 = await makeTestPhone('dev_42e1', '14B');

    const r1 = await createSignedRecord<SensorSummaryPayload>({
      flightId: 'SIM482',
      deviceId: p1.deviceId,
      seat: p1.seat,
      seq: 1,
      type: 'sensor_summary',
      payload: {
        windowMs: 1000,
        peakG: 1.05,
        meanG: 1.0,
        gyroPeakDps: 8,
        pressureDeltaHpa: 0,
        freefallMs: 0,
      },
      prevHash: 'GENESIS',
      privateKey: p1.privateKey,
    });
    p1.ownChain.push(r1);

    const normalMeta: FlightMeta = {
      flightId: 'SIM482',
      status: 'normal',
      incidentTs: null,
      rulesVersion: '1',
    };
    const normalRep = await replicateChainToNeighbors(p1, [p1, p2, p3], normalMeta, 8, false);
    expect(normalRep.relayedTo).toEqual([]);

    const incidentMeta: FlightMeta = {
      flightId: 'SIM482',
      status: 'incident',
      incidentTs: new Date().toISOString(),
      rulesVersion: '1',
    };
    const incidentRep = await replicateChainToNeighbors(p1, [p1, p2, p3], incidentMeta, 8, true);
    expect(incidentRep.relayedTo).toEqual(['dev_91bc', 'dev_42e1']);
    expect(incidentRep.updatedPhones[1].neighborChains['dev_7f3a']).toHaveLength(1);
    expect(incidentRep.updatedPhones[1].ownChain.some((r) => r.type === 'relay')).toBe(true);
  });

  it('enforces gateway size/signature limits and 2+ neighbor safety confirmation', async () => {
    const gateway = new HardenedGateway();
    const phone = await makeTestPhone('dev_7f3a', '14C');
    const validRec = await createSignedRecord<SensorSummaryPayload>({
      flightId: 'SIM482',
      deviceId: phone.deviceId,
      seat: phone.seat,
      seq: 1,
      type: 'sensor_summary',
      payload: {
        windowMs: 1000,
        peakG: 6.2,
        meanG: 1.4,
        gyroPeakDps: 310,
        pressureDeltaHpa: 0.2,
        freefallMs: 420,
      },
      prevHash: 'GENESIS',
      privateKey: phone.privateKey,
    });

    expect((await gateway.ingestRecord(validRec, phone.publicKey)).accepted).toBe(true);
    expect(
      (
        await gateway.ingestRecord(
          { ...validRec, recordId: 'dev_7f3a_000099', sig: 'invalid-sig' },
          phone.publicKey
        )
      ).accepted
    ).toBe(false);

    const now = 1_700_000_000_000;
    expect(
      shouldTriggerIncidentFromNeighbors(
        [{ deviceId: 'dev_91bc', detected: true, tsMs: now - 500 }],
        'dev_7f3a',
        now,
        3000
      )
    ).toBe(false);

    expect(
      shouldTriggerIncidentFromNeighbors(
        [
          { deviceId: 'dev_91bc', detected: true, tsMs: now - 500 },
          { deviceId: 'dev_42e1', detected: true, tsMs: now - 1500 },
        ],
        'dev_7f3a',
        now,
        3000
      )
    ).toBe(true);
  });

  it('flags broken chains when merging evidence after tampering', async () => {
    const p1 = await makeTestPhone('dev_7f3a', '14C');
    const r1 = await createSignedRecord<SensorSummaryPayload>({
      flightId: 'SIM482',
      deviceId: p1.deviceId,
      seat: p1.seat,
      seq: 1,
      type: 'sensor_summary',
      payload: {
        windowMs: 1000,
        peakG: 1.1,
        meanG: 1.0,
        gyroPeakDps: 10,
        pressureDeltaHpa: 0,
        freefallMs: 0,
      },
      prevHash: 'GENESIS',
      privateKey: p1.privateKey,
    });
    p1.ownChain.push({
      ...r1,
      payload: { ...(r1.payload as SensorSummaryPayload), peakG: 8.8 },
    });

    const merged = await mergeAndReconstructEvidence([p1]);
    expect(merged.integrityFlags.length).toBeGreaterThan(0);
  });
});
