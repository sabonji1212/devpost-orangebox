export type EngineSource = 'on_device' | 'cloud';

export type FlightStatus = 'normal' | 'incident';

export type RecordType = 'sensor_summary' | 'incident' | 'status' | 'note' | 'relay';

export type IncidentKind = 'impact' | 'turbulence' | 'drop' | 'decompression' | 'none';

export type PassengerStatusCode = 'ok' | 'injured' | 'trapped' | 'needs_help' | 'unknown';

export type CheckInSource = 'voice' | 'text';

export interface SensorSummaryPayload {
  windowMs: number;
  peakG: number;
  meanG: number;
  gyroPeakDps: number;
  pressureDeltaHpa: number;
  freefallMs: number;
}

export interface IncidentPayload {
  detected: boolean;
  kind: IncidentKind;
  confidence: number;
  reason: string;
  engine: EngineSource;
}

export interface StatusPayload {
  status: PassengerStatusCode;
  injuries: string[];
  nearExit: boolean | null;
  needsHelp: boolean | null;
  urgency: number;
  summary: string;
  source: CheckInSource;
}

export interface NotePayload {
  text: string;
  mediaRef: string | null;
}

export interface RelayPayload {
  fromDeviceId: string;
  records: number;
  lastHash: string;
}

export type RecordPayload =
  | SensorSummaryPayload
  | IncidentPayload
  | StatusPayload
  | NotePayload
  | RelayPayload;

export interface OrangeboxRecord<T extends RecordPayload = RecordPayload> {
  recordId: string;
  flightId: string;
  deviceId: string;
  seat: string;
  seq: number;
  ts: string;
  type: RecordType;
  payload: T;
  prevHash: string;
  hash: string;
  sig: string;
}

export interface DeviceIdentity {
  name: string;
  bloodType: string;
  emergencyContact: string;
}

export interface DeviceMetadata {
  ownerUid: string;
  seat: string;
  publicKey: string;
  lastSeq: number;
  lastHash: string;
  lastSeenTs: string;
}

export interface FlightMeta {
  flightId: string;
  status: FlightStatus;
  incidentTs: string | null;
  rulesVersion: string;
}

export interface ReplicationMessage {
  deviceId: string;
  fromSeq: number;
  toSeq: number;
  records: OrangeboxRecord[];
  sig: string;
}

export interface RemoteConfigValues {
  impact_peak_g: number;
  freefall_ms: number;
  window_ms: number;
  replication_fanout: number;
  enable_voice: boolean;
  rules_version: string;
  cloud_model: string;
}

export interface SensorFeatures {
  peakG: number;
  meanG: number;
  freefallMs: number;
  gyroPeakDps: number;
  pressureDeltaHpa: number;
  stillnessAfterMs: number;
  phoneHeldInHand: boolean;
}

export interface IncidentDetectorResponse {
  detected: boolean;
  kind: IncidentKind;
  confidence: number;
  reason: string;
}

export interface IncidentDetectorResult extends IncidentDetectorResponse {
  engine: EngineSource;
  simulated?: boolean;
  latencyMs?: number;
}

export interface CheckInStatusResponse {
  status: PassengerStatusCode;
  injuries: string[];
  nearExit: boolean | null;
  needsHelp: boolean | null;
  urgency: number;
  summary: string;
}

export interface CheckInStatusResult extends CheckInStatusResponse {
  engine: EngineSource;
  simulated?: boolean;
  latencyMs?: number;
}

export interface GapCheckResponse {
  questions: string[];
}

export interface GapCheckResult extends GapCheckResponse {
  engine: EngineSource;
  simulated?: boolean;
}

export interface TimelineEntry {
  ts: string;
  event: string;
  sources: string[];
}

export interface SeatMapEntry {
  seat: string;
  status: PassengerStatusCode;
  confidence: number;
  lastSeenTs: string;
  evidence: string[];
  sources: string[];
  recoveredFromNeighbor: boolean;
}

export interface RescuePriorityEntry {
  rank: number;
  seat: string;
  reason: string;
}

export interface HypothesisEntry {
  label: string;
  likelihood: 'low' | 'medium' | 'high';
  supporting: string[];
  contradicting: string[];
}

export interface CloudAnalystResponse {
  timeline: TimelineEntry[];
  seatMap: Array<{
    seat: string;
    status: PassengerStatusCode;
    confidence: number;
    sources: string[];
  }>;
  rescuePriority: RescuePriorityEntry[];
  integrityFlags: string[];
  hypotheses: HypothesisEntry[];
  missingEvidence: string[];
}

export interface CloudAnalystReport extends CloudAnalystResponse {
  reportId: string;
  flightId: string;
  generatedAt: string;
  engine: EngineSource;
  simulated?: boolean;
  seatMap: SeatMapEntry[];
}

export interface DeviceKeyMaterial {
  publicKey: string;
  privateKey: CryptoKey;
}

export interface SimulatedPhone {
  deviceId: string;
  seat: string;
  optedIn: boolean;
  destroyed: boolean;
  identity: DeviceIdentity;
  publicKey: string;
  privateKey: CryptoKey;
  ownChain: OrangeboxRecord[];
  neighborChains: Record<string, OrangeboxRecord[]>;
  latestDetector?: IncidentDetectorResult;
  latestStatus?: CheckInStatusResult;
  gapQuestions?: string[];
  confirmedByNeighbors?: boolean;
  syncedSeq: number;
}

export interface HardenedCoreEntry {
  acceptedAt: string;
  sourceDeviceId: string;
  record: OrangeboxRecord;
}

export interface VerificationResult {
  valid: boolean;
  flags: string[];
}

export interface MergedEvidence {
  records: OrangeboxRecord[];
  deviceStatusById: Record<
    string,
    {
      seat: string;
      destroyed: boolean;
      recoveredFromNeighbor: boolean;
      recordCount: number;
      lastSeenTs: string | null;
      sources: string[];
      holdingNeighbors: string[];
    }
  >;
  integrityFlags: string[];
}
