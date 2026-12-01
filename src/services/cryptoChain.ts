import {
  DeviceKeyMaterial,
  OrangeboxRecord,
  RecordPayload,
  RecordType,
  VerificationResult,
} from '../types/orangebox';

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable in this environment.');
  }
  return subtle;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Deterministic canonical JSON serialization: sorted object keys, no whitespace.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalJson(item))).join(',')}]`;
  }

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();

  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const subtle = getSubtle();
  const encoded = new TextEncoder().encode(input);
  const digest = await subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Exact hash rule from DATA_MODEL.md:
 * SHA-256(prevHash + "|" + seq + "|" + ts + "|" + type + "|" + canonicalJson(payload))
 */
export async function computeRecordHash(
  prevHash: string,
  seq: number,
  ts: string,
  type: RecordType,
  payload: RecordPayload
): Promise<string> {
  const preimage = `${prevHash}|${seq}|${ts}|${type}|${canonicalJson(payload)}`;
  return sha256Hex(preimage);
}

export async function generateDeviceKeyPair(): Promise<DeviceKeyMaterial> {
  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const spki = await subtle.exportKey('spki', keyPair.publicKey);
  return {
    publicKey: bytesToBase64(new Uint8Array(spki)),
    privateKey: keyPair.privateKey,
  };
}

export async function signString(privateKey: CryptoKey, message: string): Promise<string> {
  const subtle = getSubtle();
  const data = new TextEncoder().encode(message);
  const signature = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data);
  return bytesToBase64(new Uint8Array(signature));
}

export async function verifyStringSignature(
  publicKeyB64: string,
  message: string,
  sigB64: string
): Promise<boolean> {
  try {
    const subtle = getSubtle();
    const keyBytes = base64ToBytes(publicKeyB64);
    const sigBytes = base64ToBytes(sigB64);
    const key = await subtle.importKey(
      'spki',
      keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(message);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength),
      data
    );
  } catch {
    return false;
  }
}

export function formatRecordId(deviceId: string, seq: number): string {
  return `${deviceId}_${String(seq).padStart(6, '0')}`;
}

export interface CreateRecordInput<T extends RecordPayload> {
  flightId: string;
  deviceId: string;
  seat: string;
  seq: number;
  ts?: string;
  type: RecordType;
  payload: T;
  prevHash: string;
  privateKey: CryptoKey;
}

export async function createSignedRecord<T extends RecordPayload>(
  input: CreateRecordInput<T>
): Promise<OrangeboxRecord<T>> {
  const ts = input.ts ?? new Date().toISOString();
  const hash = await computeRecordHash(
    input.prevHash,
    input.seq,
    ts,
    input.type,
    input.payload
  );
  const sig = await signString(input.privateKey, hash);
  return {
    recordId: formatRecordId(input.deviceId, input.seq),
    flightId: input.flightId,
    deviceId: input.deviceId,
    seat: input.seat,
    seq: input.seq,
    ts,
    type: input.type,
    payload: input.payload,
    prevHash: input.prevHash,
    hash,
    sig,
  };
}

export async function verifyRecord(
  record: OrangeboxRecord,
  expectedPrevHash?: string,
  publicKeyB64?: string
): Promise<VerificationResult> {
  const flags: string[] = [];

  if (expectedPrevHash !== undefined && record.prevHash !== expectedPrevHash) {
    flags.push(
      `Broken prevHash on ${record.recordId}: expected ${expectedPrevHash.slice(0, 10)}, got ${record.prevHash.slice(0, 10)}`
    );
  }

  const expectedHash = await computeRecordHash(
    record.prevHash,
    record.seq,
    record.ts,
    record.type,
    record.payload
  );
  if (expectedHash !== record.hash) {
    flags.push(`Hash mismatch on ${record.recordId} (tampered payload or header)`);
  }

  if (publicKeyB64) {
    const validSig = await verifyStringSignature(publicKeyB64, record.hash, record.sig);
    if (!validSig) {
      flags.push(`Invalid device signature on ${record.recordId}`);
    }
  }

  return {
    valid: flags.length === 0,
    flags,
  };
}

export async function verifyChain(
  records: OrangeboxRecord[],
  publicKeyB64?: string,
  requireGenesisFromSeq1: boolean = true
): Promise<VerificationResult> {
  const flags: string[] = [];
  if (records.length === 0) {
    return { valid: true, flags };
  }

  const sorted = [...records].sort((a, b) => a.seq - b.seq);

  for (let i = 0; i < sorted.length; i += 1) {
    const rec = sorted[i];
    let expectedPrevHash: string | undefined;

    if (i === 0) {
      if (requireGenesisFromSeq1) {
        if (rec.seq !== 1) {
          flags.push(`Chain for ${rec.deviceId} starts at seq ${rec.seq} instead of 1`);
        }
        expectedPrevHash = 'GENESIS';
      }
    } else {
      const prev = sorted[i - 1];
      if (rec.seq !== prev.seq + 1) {
        flags.push(
          `Sequence gap for ${rec.deviceId}: seq ${prev.seq} followed by ${rec.seq}`
        );
      }
      expectedPrevHash = prev.hash;
      if (Date.parse(rec.ts) < Date.parse(prev.ts)) {
        flags.push(
          `Out-of-order timestamp on ${rec.recordId}: ${rec.ts} < ${prev.ts}`
        );
      }
    }

    const res = await verifyRecord(rec, expectedPrevHash, publicKeyB64);
    flags.push(...res.flags);
  }

  return {
    valid: flags.length === 0,
    flags,
  };
}

export function replicationBatchSigningPayload(
  deviceId: string,
  fromSeq: number,
  toSeq: number,
  lastHash: string
): string {
  return `REPLICATE|${deviceId}|${fromSeq}|${toSeq}|${lastHash}`;
}
