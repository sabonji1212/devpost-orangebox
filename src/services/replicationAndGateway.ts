import {
  FlightMeta,
  HardenedCoreEntry,
  MergedEvidence,
  OrangeboxRecord,
  RelayPayload,
  ReplicationMessage,
  SimulatedPhone,
} from '../types/orangebox';
import {
  createSignedRecord,
  replicationBatchSigningPayload,
  signString,
  verifyChain,
  verifyRecord,
  verifyStringSignature,
} from './cryptoChain';

export const MAX_GATEWAY_RECORD_BYTES = 4096;

export interface NeighborDetectionEvent {
  deviceId: string;
  detected: boolean;
  tsMs: number;
}

/**
 * Safety rule from PROMPTS.md section 1:
 * If two or more neighbor phones report detected: true within 3 seconds,
 * treat the incident as confirmed even if this phone's model said no.
 */
export function shouldTriggerIncidentFromNeighbors(
  events: NeighborDetectionEvent[],
  selfDeviceId: string,
  nowMs: number,
  windowMs: number = 3000
): boolean {
  const confirmingNeighbors = new Set<string>();
  for (const evt of events) {
    if (
      evt.deviceId !== selfDeviceId &&
      evt.detected &&
      Math.abs(nowMs - evt.tsMs) <= windowMs
    ) {
      confirmingNeighbors.add(evt.deviceId);
    }
  }
  return confirmingNeighbors.size >= 2;
}

export async function buildReplicationMessage(
  sender: SimulatedPhone
): Promise<ReplicationMessage | null> {
  if (sender.destroyed || sender.ownChain.length === 0) {
    return null;
  }
  const records = [...sender.ownChain].sort((a, b) => a.seq - b.seq);
  const fromSeq = records[0].seq;
  const toSeq = records[records.length - 1].seq;
  const lastHash = records[records.length - 1].hash;
  const sig = await signString(
    sender.privateKey,
    replicationBatchSigningPayload(sender.deviceId, fromSeq, toSeq, lastHash)
  );
  return {
    deviceId: sender.deviceId,
    fromSeq,
    toSeq,
    records,
    sig,
  };
}

export async function verifyReplicationMessage(
  msg: ReplicationMessage,
  senderPublicKey: string
): Promise<{ valid: boolean; reason?: string }> {
  if (msg.records.length === 0) {
    return { valid: false, reason: 'Empty replication batch' };
  }
  const sorted = [...msg.records].sort((a, b) => a.seq - b.seq);
  const lastHash = sorted[sorted.length - 1].hash;

  const batchSigOk = await verifyStringSignature(
    senderPublicKey,
    replicationBatchSigningPayload(msg.deviceId, msg.fromSeq, msg.toSeq, lastHash),
    msg.sig
  );
  if (!batchSigOk) {
    return { valid: false, reason: 'Invalid replication batch signature' };
  }

  const chainCheck = await verifyChain(sorted, senderPublicKey, sorted[0].seq === 1);
  if (!chainCheck.valid) {
    return { valid: false, reason: chainCheck.flags[0] };
  }

  return { valid: true };
}

/**
 * Replicates sender's chain to up to `fanout` neighbor phones.
 * Per DATA_MODEL.md section 4: replication starts ONLY when flightMeta.status === 'incident'
 * or sender has an incident trigger. Nothing is shared in normal flight.
 */
export async function replicateChainToNeighbors(
  sender: SimulatedPhone,
  allPhones: SimulatedPhone[],
  flightMeta: FlightMeta,
  fanout: number = 8,
  senderDetectedIncident: boolean = false
): Promise<{ updatedPhones: SimulatedPhone[]; relayedTo: string[]; droppedReasons: string[] }> {
  if (flightMeta.status !== 'incident' && !senderDetectedIncident) {
    return { updatedPhones: allPhones, relayedTo: [], droppedReasons: [] };
  }

  const message = await buildReplicationMessage(sender);
  if (!message) {
    return { updatedPhones: allPhones, relayedTo: [], droppedReasons: [] };
  }

  const verification = await verifyReplicationMessage(message, sender.publicKey);
  if (!verification.valid) {
    return {
      updatedPhones: allPhones,
      relayedTo: [],
      droppedReasons: [verification.reason ?? 'Invalid replication message'],
    };
  }

  const candidates = allPhones.filter(
    (p) => p.deviceId !== sender.deviceId && !p.destroyed && p.optedIn
  );
  const targets = candidates.slice(0, Math.max(0, fanout));
  const targetIds = new Set(targets.map((t) => t.deviceId));

  const relayedTo: string[] = [];
  const updatedPhones: SimulatedPhone[] = [];

  for (const phone of allPhones) {
    if (!targetIds.has(phone.deviceId)) {
      updatedPhones.push(phone);
      continue;
    }

    const existing = phone.neighborChains[sender.deviceId] ?? [];
    const byRecordId = new Map<string, OrangeboxRecord>();
    for (const r of existing) {
      byRecordId.set(r.recordId, r);
    }
    for (const r of message.records) {
      byRecordId.set(r.recordId, r);
    }
    const mergedChain = Array.from(byRecordId.values()).sort((a, b) => a.seq - b.seq);
    const lastCopied = mergedChain[mergedChain.length - 1];

    const lastOwn = phone.ownChain[phone.ownChain.length - 1];
    const nextSeq = lastOwn ? lastOwn.seq + 1 : 1;
    const prevHash = lastOwn ? lastOwn.hash : 'GENESIS';

    const alreadyRelayedSame =
      lastOwn?.type === 'relay' &&
      (lastOwn.payload as RelayPayload).fromDeviceId === sender.deviceId &&
      (lastOwn.payload as RelayPayload).lastHash === lastCopied.hash;

    let nextOwnChain = phone.ownChain;
    if (!alreadyRelayedSame) {
      const relayRecord = await createSignedRecord<RelayPayload>({
        flightId: flightMeta.flightId,
        deviceId: phone.deviceId,
        seat: phone.seat,
        seq: nextSeq,
        type: 'relay',
        payload: {
          fromDeviceId: sender.deviceId,
          records: mergedChain.length,
          lastHash: lastCopied.hash,
        },
        prevHash,
        privateKey: phone.privateKey,
      });
      nextOwnChain = [...phone.ownChain, relayRecord];
    }

    relayedTo.push(phone.deviceId);
    updatedPhones.push({
      ...phone,
      ownChain: nextOwnChain,
      neighborChains: {
        ...phone.neighborChains,
        [sender.deviceId]: mergedChain,
      },
    });
  }

  return { updatedPhones, relayedTo, droppedReasons: [] };
}

/**
 * Simulated one-way Cabin Gateway ("hardened core") per DATA_MODEL.md section 5.
 * Accepts only valid record shapes under size limit with a valid device signature.
 */
export class HardenedGateway {
  private entries: HardenedCoreEntry[] = [];
  private seenRecordIds = new Set<string>();

  public getCoreEntries(): HardenedCoreEntry[] {
    return [...this.entries];
  }

  public clear(): void {
    this.entries = [];
    this.seenRecordIds.clear();
  }

  public async ingestRecord(
    record: OrangeboxRecord,
    publicKeyB64: string
  ): Promise<{ accepted: boolean; reason?: string }> {
    const serializedBytes = new TextEncoder().encode(JSON.stringify(record)).length;
    if (serializedBytes > MAX_GATEWAY_RECORD_BYTES) {
      return {
        accepted: false,
        reason: `Rejected ${record.recordId}: exceeds ${MAX_GATEWAY_RECORD_BYTES} byte gateway limit`,
      };
    }

    if (this.seenRecordIds.has(record.recordId)) {
      return { accepted: false, reason: 'Duplicate recordId (append-only store)' };
    }

    const check = await verifyRecord(record, undefined, publicKeyB64);
    if (!check.valid) {
      return {
        accepted: false,
        reason: check.flags[0] ?? 'Invalid record hash or signature',
      };
    }

    this.seenRecordIds.add(record.recordId);
    this.entries.push({
      acceptedAt: new Date().toISOString(),
      sourceDeviceId: record.deviceId,
      record,
    });
    return { accepted: true };
  }
}

/**
 * Merges surviving phones' own chains, neighbor-copied chains, and gateway core entries.
 * Tracks whether destroyed phones' records were recovered from neighbor devices.
 */
export async function mergeAndReconstructEvidence(
  phones: SimulatedPhone[],
  gatewayEntries: HardenedCoreEntry[] = []
): Promise<MergedEvidence> {
  const publicKeysByDevice: Record<string, string> = {};
  for (const phone of phones) {
    publicKeysByDevice[phone.deviceId] = phone.publicKey;
  }

  const recordsByDevice: Record<string, Map<string, OrangeboxRecord>> = {};
  const holdingNeighborsByDevice: Record<string, Set<string>> = {};
  const integrityFlags: string[] = [];

  for (const phone of phones) {
    if (!recordsByDevice[phone.deviceId]) {
      recordsByDevice[phone.deviceId] = new Map();
    }
    if (!holdingNeighborsByDevice[phone.deviceId]) {
      holdingNeighborsByDevice[phone.deviceId] = new Set();
    }

    // Surviving phone contributes its own chain; a destroyed phone cannot upload directly
    if (!phone.destroyed) {
      for (const rec of phone.ownChain) {
        recordsByDevice[phone.deviceId].set(rec.recordId, rec);
      }
    }

    // Surviving phones also contribute all neighbor copies they hold
    if (!phone.destroyed) {
      for (const [originDeviceId, chain] of Object.entries(phone.neighborChains)) {
        if (!recordsByDevice[originDeviceId]) {
          recordsByDevice[originDeviceId] = new Map();
        }
        if (!holdingNeighborsByDevice[originDeviceId]) {
          holdingNeighborsByDevice[originDeviceId] = new Set();
        }
        holdingNeighborsByDevice[originDeviceId].add(phone.deviceId);

        for (const rec of chain) {
          const existing = recordsByDevice[originDeviceId].get(rec.recordId);
          if (existing && existing.hash !== rec.hash) {
            integrityFlags.push(
              `Conflict for ${rec.recordId}: neighbor ${phone.deviceId} holds hash ${rec.hash.slice(0, 8)} vs ${existing.hash.slice(0, 8)}`
            );
          } else {
            recordsByDevice[originDeviceId].set(rec.recordId, rec);
          }
        }
      }
    }
  }

  for (const entry of gatewayEntries) {
    const rec = entry.record;
    if (!recordsByDevice[rec.deviceId]) {
      recordsByDevice[rec.deviceId] = new Map();
    }
    const existing = recordsByDevice[rec.deviceId].get(rec.recordId);
    if (existing && existing.hash !== rec.hash) {
      integrityFlags.push(
        `Conflict for ${rec.recordId}: gateway core differs from phone copy`
      );
    } else if (!existing) {
      recordsByDevice[rec.deviceId].set(rec.recordId, rec);
    }
  }

  const allRecords: OrangeboxRecord[] = [];
  const deviceStatusById: MergedEvidence['deviceStatusById'] = {};

  for (const phone of phones) {
    const map = recordsByDevice[phone.deviceId] ?? new Map();
    const chain = Array.from(map.values()).sort((a, b) => a.seq - b.seq);
    const verify = await verifyChain(chain, publicKeysByDevice[phone.deviceId], chain.length > 0 && chain[0].seq === 1);
    integrityFlags.push(...verify.flags);

    allRecords.push(...chain);

    const lastRec = chain[chain.length - 1];
    const holdingNeighbors = Array.from(holdingNeighborsByDevice[phone.deviceId] ?? []);
    const recoveredFromNeighbor = phone.destroyed && chain.length > 0 && holdingNeighbors.length > 0;

    deviceStatusById[phone.deviceId] = {
      seat: phone.seat,
      destroyed: phone.destroyed,
      recoveredFromNeighbor,
      recordCount: chain.length,
      lastSeenTs: lastRec ? lastRec.ts : null,
      sources: chain.map((r) => r.recordId),
      holdingNeighbors,
    };
  }

  allRecords.sort((a, b) => {
    const t = Date.parse(a.ts) - Date.parse(b.ts);
    return t !== 0 ? t : a.seq - b.seq;
  });

  return {
    records: allRecords,
    deviceStatusById,
    integrityFlags: Array.from(new Set(integrityFlags)),
  };
}
