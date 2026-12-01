import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal } from 'lucide-react';
import { CabinSeatGrid } from './components/CabinSeatGrid';
import { CloudAnalystPanel } from './components/CloudAnalystPanel';
import { ControlHeader } from './components/ControlHeader';
import { PhoneInspector } from './components/PhoneInspector';
import {
  createSignedRecord,
  generateDeviceKeyPair,
} from './services/cryptoChain';
import {
  DEFAULT_REMOTE_CONFIG,
  ensureSignedInPassenger,
  fetchRemoteConfigValues,
  initFirebaseAppCheck,
  isFirebaseConfigured,
  syncPhoneToFirestore,
} from './services/firebase';
import {
  runCheckInStructuring,
  runCloudAnalyst,
  runGapCheck,
  runIncidentDetector,
} from './services/hybridInference';
import {
  HardenedGateway,
  mergeAndReconstructEvidence,
  NeighborDetectionEvent,
  replicateChainToNeighbors,
  shouldTriggerIncidentFromNeighbors,
} from './services/replicationAndGateway';
import {
  DEFAULT_FLIGHT_ID,
  generateTelemetryFrame,
  PASSENGER_SEEDS,
  passesPreFilter,
  TelemetryScenarioKind,
} from './services/telemetrySimulator';
import {
  CloudAnalystReport,
  FlightMeta,
  HardenedCoreEntry,
  IncidentPayload,
  OrangeboxRecord,
  RemoteConfigValues,
  SensorSummaryPayload,
  SimulatedPhone,
  StatusPayload,
} from './types/orangebox';

interface LogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'alert' | 'ok';
  message: string;
}

async function createInitialPhones(
  flightId: string,
  windowMs: number
): Promise<SimulatedPhone[]> {
  const phones: SimulatedPhone[] = [];

  for (let i = 0; i < PASSENGER_SEEDS.length; i += 1) {
    const seed = PASSENGER_SEEDS[i];
    const keys = await generateDeviceKeyPair();
    const frame = generateTelemetryFrame('cruise', windowMs, i * 0.3);
    const genesisRecord = await createSignedRecord<SensorSummaryPayload>({
      flightId,
      deviceId: seed.deviceId,
      seat: seed.seat,
      seq: 1,
      type: 'sensor_summary',
      payload: frame.summary,
      prevHash: 'GENESIS',
      privateKey: keys.privateKey,
    });

    phones.push({
      deviceId: seed.deviceId,
      seat: seed.seat,
      optedIn: seed.optedIn,
      destroyed: false,
      identity: {
        name: seed.name,
        bloodType: seed.bloodType,
        emergencyContact: seed.emergencyContact,
      },
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      ownChain: [genesisRecord],
      neighborChains: {},
      syncedSeq: 0,
    });
  }

  return phones;
}

export function App() {
  const [flightMeta, setFlightMeta] = useState<FlightMeta>({
    flightId: DEFAULT_FLIGHT_ID,
    status: 'normal',
    incidentTs: null,
    rulesVersion: DEFAULT_REMOTE_CONFIG.rules_version,
  });
  const [airplaneMode, setAirplaneMode] = useState(true);
  const [forceOnDeviceUnavailable, setForceOnDeviceUnavailable] = useState(false);
  const [remoteConfig, setRemoteConfig] = useState<RemoteConfigValues>(DEFAULT_REMOTE_CONFIG);
  const [remoteConfigSource, setRemoteConfigSource] = useState<'remote_config' | 'defaults'>('defaults');

  const [phones, setPhones] = useState<SimulatedPhone[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(PASSENGER_SEEDS[0].deviceId);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [report, setReport] = useState<CloudAnalystReport | null>(null);
  const [gatewayEntries, setGatewayEntries] = useState<HardenedCoreEntry[]>([]);
  const [gatewayRejected, setGatewayRejected] = useState(0);
  const [syncedToCloudCount, setSyncedToCloudCount] = useState(0);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const gatewayRef = useRef(new HardenedGateway());

  const appendLog = useCallback((level: LogEntry['level'], message: string) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ts: new Date().toISOString().slice(11, 19),
        level,
        message,
      },
      ...prev.slice(0, 39),
    ]);
  }, []);

  const bootstrapSimulation = useCallback(async () => {
    gatewayRef.current.clear();
    const initialPhones = await createInitialPhones(
      DEFAULT_FLIGHT_ID,
      DEFAULT_REMOTE_CONFIG.window_ms
    );
    setPhones(initialPhones);
    setSelectedDeviceId(initialPhones[0]?.deviceId ?? '');
    setFlightMeta({
      flightId: DEFAULT_FLIGHT_ID,
      status: 'normal',
      incidentTs: null,
      rulesVersion: remoteConfig.rules_version,
    });
    setReport(null);
    setGatewayEntries([]);
    setGatewayRejected(0);
    setSyncedToCloudCount(0);
    setAirplaneMode(true);
    appendLog(
      'info',
      `Boarded ${initialPhones.length} opted-in passenger phones in Airplane Mode. GENESIS sensor summaries sealed locally; nothing transmitted.`
    );
  }, [appendLog, remoteConfig.rules_version]);

  useEffect(() => {
    initFirebaseAppCheck();
    void fetchRemoteConfigValues().then(({ values, source }) => {
      setRemoteConfig(values);
      setRemoteConfigSource(source);
    });
    void bootstrapSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ingestIntoGateway = useCallback(
    async (records: OrangeboxRecord[], publicKey: string) => {
      let rejectedDelta = 0;
      for (const rec of records) {
        const res = await gatewayRef.current.ingestRecord(rec, publicKey);
        if (!res.accepted && res.reason && !res.reason.includes('Duplicate')) {
          rejectedDelta += 1;
          appendLog('warn', `Gateway rejected record: ${res.reason}`);
        }
      }
      setGatewayEntries(gatewayRef.current.getCoreEntries());
      if (rejectedDelta > 0) {
        setGatewayRejected((prev) => prev + rejectedDelta);
      }
    },
    [appendLog]
  );

  const runTelemetryScenario = async (scenario: TelemetryScenarioKind) => {
    if (phones.length === 0) return;
    setBusyAction(scenario);

    try {
      let updatedPhones = [...phones];
      const detectionEvents: NeighborDetectionEvent[] = [];
      const nowMs = Date.now();
      let prefilterCalls = 0;
      let firedCount = 0;

      for (let i = 0; i < updatedPhones.length; i += 1) {
        const phone = updatedPhones[i];
        if (phone.destroyed || !phone.optedIn) continue;

        const frame = generateTelemetryFrame(scenario, remoteConfig.window_ms, i * 0.25);
        const lastRec = phone.ownChain[phone.ownChain.length - 1];
        const summaryRec = await createSignedRecord<SensorSummaryPayload>({
          flightId: flightMeta.flightId,
          deviceId: phone.deviceId,
          seat: phone.seat,
          seq: (lastRec?.seq ?? 0) + 1,
          type: 'sensor_summary',
          payload: frame.summary,
          prevHash: lastRec?.hash ?? 'GENESIS',
          privateKey: phone.privateKey,
        });

        let nextChain = [...phone.ownChain, summaryRec];
        let latestDetector = phone.latestDetector;

        if (passesPreFilter(frame.features, remoteConfig)) {
          prefilterCalls += 1;
          const detector = await runIncidentDetector(frame.features, {
            airplaneMode,
            forceOnDeviceUnavailable,
            cloudModel: remoteConfig.cloud_model,
          });
          latestDetector = detector;

          const incidentRec = await createSignedRecord<IncidentPayload>({
            flightId: flightMeta.flightId,
            deviceId: phone.deviceId,
            seat: phone.seat,
            seq: summaryRec.seq + 1,
            type: 'incident',
            payload: {
              detected: detector.detected,
              kind: detector.kind,
              confidence: detector.confidence,
              reason: detector.reason,
              engine: detector.engine,
            },
            prevHash: summaryRec.hash,
            privateKey: phone.privateKey,
          });
          nextChain = [...nextChain, incidentRec];

          detectionEvents.push({
            deviceId: phone.deviceId,
            detected: detector.detected,
            tsMs: nowMs,
          });

          if (detector.detected) {
            firedCount += 1;
          }
        }

        updatedPhones[i] = {
          ...phone,
          ownChain: nextChain,
          latestDetector,
        };
      }

      // Neighbor confirmation safety rule (2+ neighbors within 3s)
      updatedPhones = updatedPhones.map((phone) => {
        if (phone.destroyed) return phone;
        const confirmed = shouldTriggerIncidentFromNeighbors(
          detectionEvents,
          phone.deviceId,
          nowMs,
          3000
        );
        return confirmed ? { ...phone, confirmedByNeighbors: true } : phone;
      });

      const incidentTriggered = firedCount > 0;
      const nextFlightMeta: FlightMeta = incidentTriggered
        ? {
            ...flightMeta,
            status: 'incident',
            incidentTs: flightMeta.incidentTs ?? new Date().toISOString(),
          }
        : flightMeta;

      if (incidentTriggered) {
        setFlightMeta(nextFlightMeta);
        for (const sender of [...updatedPhones]) {
          if (sender.destroyed) continue;
          const rep = await replicateChainToNeighbors(
            sender,
            updatedPhones,
            nextFlightMeta,
            remoteConfig.replication_fanout,
            Boolean(sender.latestDetector?.detected || sender.confirmedByNeighbors)
          );
          updatedPhones = rep.updatedPhones;
        }

        for (const p of updatedPhones) {
          if (!p.destroyed) {
            await ingestIntoGateway(p.ownChain, p.publicKey);
          }
        }

        appendLog(
          'alert',
          `IMPACT DETECTED on ${firedCount} phones (${prefilterCalls} pre-filter triggers). Replicated chains across up to ${remoteConfig.replication_fanout} neighbors & sealed into gateway core.`
        );
      } else if (prefilterCalls === 0) {
        appendLog(
          'info',
          `${scenario.toUpperCase()} window sealed locally. Pre-filter stayed below thresholds (peak >= ${remoteConfig.impact_peak_g}g / freefall >= ${remoteConfig.freefall_ms}ms) — AI model not invoked; nothing shared.`
        );
      } else {
        appendLog(
          'ok',
          `${scenario.toUpperCase()} inspected by detector on ${prefilterCalls} phone(s): classified as non-emergency (detected: false). Normal flight preserved.`
        );
      }

      setPhones(updatedPhones);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitCheckIn = async (
    deviceId: string,
    transcript: string,
    source: 'text' | 'voice'
  ) => {
    const target = phones.find((p) => p.deviceId === deviceId);
    if (!target || target.destroyed) return;
    setBusyAction('checkin');

    try {
      const structured = await runCheckInStructuring(transcript, {
        airplaneMode,
        forceOnDeviceUnavailable,
        cloudModel: remoteConfig.cloud_model,
      });
      const gap = await runGapCheck(structured, {
        airplaneMode,
        forceOnDeviceUnavailable,
        cloudModel: remoteConfig.cloud_model,
      });

      const lastRec = target.ownChain[target.ownChain.length - 1];
      const statusRec = await createSignedRecord<StatusPayload>({
        flightId: flightMeta.flightId,
        deviceId: target.deviceId,
        seat: target.seat,
        seq: (lastRec?.seq ?? 0) + 1,
        type: 'status',
        payload: {
          status: structured.status,
          injuries: structured.injuries,
          nearExit: structured.nearExit,
          needsHelp: structured.needsHelp,
          urgency: structured.urgency,
          summary: structured.summary,
          source,
        },
        prevHash: lastRec?.hash ?? 'GENESIS',
        privateKey: target.privateKey,
      });

      let updatedPhones = phones.map((p) =>
        p.deviceId === deviceId
          ? {
              ...p,
              ownChain: [...p.ownChain, statusRec],
              latestStatus: structured,
              gapQuestions: gap.questions,
            }
          : p
      );

      const updatedSender = updatedPhones.find((p) => p.deviceId === deviceId)!;
      if (flightMeta.status === 'incident') {
        const rep = await replicateChainToNeighbors(
          updatedSender,
          updatedPhones,
          flightMeta,
          remoteConfig.replication_fanout,
          true
        );
        updatedPhones = rep.updatedPhones;
        await ingestIntoGateway([statusRec], updatedSender.publicKey);
        appendLog(
          'info',
          `Seat ${target.seat} (${deviceId}) check-in structured [${structured.engine}] & replicated to ${rep.relayedTo.length} neighbors.`
        );
      } else {
        appendLog(
          'info',
          `Seat ${target.seat} (${deviceId}) check-in structured [${structured.engine}] locally (not shared until incident).`
        );
      }

      setPhones(updatedPhones);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleDestroyPhone = (deviceId: string) => {
    setPhones((prev) =>
      prev.map((p) => {
        if (p.deviceId !== deviceId) return p;
        const nextDestroyed = !p.destroyed;
        appendLog(
          nextDestroyed ? 'warn' : 'info',
          nextDestroyed
            ? `Phone ${p.deviceId} (Seat ${p.seat}) DESTROYED — direct device storage lost.`
            : `Phone ${p.deviceId} (Seat ${p.seat}) restored.`
        );
        return { ...p, destroyed: nextDestroyed };
      })
    );
  };

  const handleTamperRecord = (deviceId: string) => {
    setPhones((prev) =>
      prev.map((p) => {
        if (p.deviceId !== deviceId || p.ownChain.length === 0) return p;
        const nextChain = p.ownChain.map((rec, idx) => {
          if (idx !== p.ownChain.length - 1) return rec;
          return {
            ...rec,
            payload: {
              ...(rec.payload as unknown as Record<string, unknown>),
              tamperedNote: 'UNAUTHORIZED_EDIT',
            } as unknown as typeof rec.payload,
          };
        });
        appendLog(
          'warn',
          `Tampered with latest record payload on ${deviceId} WITHOUT updating hash/signature. Run Cloud Analyst to verify detection.`
        );
        return { ...p, ownChain: nextChain };
      })
    );
  };

  const handleReconnectAndAnalyze = async () => {
    setBusyAction('analyst');
    setAirplaneMode(false);

    try {
      let currentPhones = [...phones];
      let totalSynced = syncedToCloudCount;

      if (isFirebaseConfigured) {
        const user = await ensureSignedInPassenger();
        if (user) {
          for (let i = 0; i < currentPhones.length; i += 1) {
            const p = currentPhones[i];
            if (p.destroyed) continue;
            const res = await syncPhoneToFirestore(flightMeta, p, user.uid);
            if (res.syncedCount > 0) {
              totalSynced += res.syncedCount;
              const maxSeq = p.ownChain[p.ownChain.length - 1]?.seq ?? p.syncedSeq;
              currentPhones[i] = { ...p, syncedSeq: maxSeq };
            }
          }
          setSyncedToCloudCount(totalSynced);
        }
      }

      const merged = await mergeAndReconstructEvidence(
        currentPhones,
        gatewayRef.current.getCoreEntries()
      );
      const nextReport = await runCloudAnalyst(flightMeta.flightId, merged, {
        airplaneMode: false,
        forceOnDeviceUnavailable,
        cloudModel: remoteConfig.cloud_model,
      });

      setPhones(currentPhones);
      setReport(nextReport);

      const recoveredSeats = nextReport.seatMap
        .filter((s) => s.recoveredFromNeighbor)
        .map((s) => s.seat);

      appendLog(
        'ok',
        `Cloud Analyst finished [${nextReport.engine}] across ${merged.records.length} merged records. Recovered from neighbors: ${
          recoveredSeats.length ? recoveredSeats.join(', ') : 'none'
        }. Integrity flags: ${nextReport.integrityFlags.length}.`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const selectedPhone =
    phones.find((p) => p.deviceId === selectedDeviceId) ?? phones[0];

  return (
    <div className="aviation-grid min-h-screen bg-slate-950 text-slate-100">
      <ControlHeader
        flightMeta={flightMeta}
        airplaneMode={airplaneMode}
        onToggleAirplaneMode={() => setAirplaneMode((v) => !v)}
        forceOnDeviceUnavailable={forceOnDeviceUnavailable}
        onToggleForceCloud={() => setForceOnDeviceUnavailable((v) => !v)}
        firebaseConfigured={isFirebaseConfigured}
        remoteConfig={remoteConfig}
        remoteConfigSource={remoteConfigSource}
        onUpdateRemoteConfig={setRemoteConfig}
        busyAction={busyAction}
        onSimulateCruise={() => void runTelemetryScenario('cruise')}
        onSimulateTurbulence={() => void runTelemetryScenario('turbulence')}
        onSimulateDrop={() => void runTelemetryScenario('drop')}
        onSimulateImpact={() => void runTelemetryScenario('impact')}
        onReconnectAndAnalyze={() => void handleReconnectAndAnalyze()}
        onReset={() => void bootstrapSimulation()}
      />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Cabin Seat View */}
        <CabinSeatGrid
          phones={phones}
          selectedDeviceId={selectedDeviceId}
          onSelectPhone={setSelectedDeviceId}
          onToggleDestroyPhone={handleToggleDestroyPhone}
        />

        {/* Two-column Workspace: Selected Phone + Cloud Analyst */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="xl:col-span-5">
            {selectedPhone && (
              <PhoneInspector
                phone={selectedPhone}
                flightStatus={flightMeta.status}
                enableVoice={remoteConfig.enable_voice}
                onSubmitCheckIn={handleSubmitCheckIn}
                onTamperRecord={handleTamperRecord}
                onToggleDestroy={handleToggleDestroyPhone}
                busy={Boolean(busyAction)}
              />
            )}
          </div>

          <div className="xl:col-span-7">
            <CloudAnalystPanel
              flightMeta={flightMeta}
              phones={phones}
              gatewayEntries={gatewayEntries}
              gatewayRejected={gatewayRejected}
              report={report}
              syncedToCloudCount={syncedToCloudCount}
            />
          </div>
        </div>

        {/* Event Trace Console */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Terminal className="h-3.5 w-3.5 text-orange-400" />
            Simulation Telemetry & Protocol Log
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto font-mono text-[11px]">
            {logs.map((entry) => (
              <div key={entry.id} className="flex gap-2">
                <span className="shrink-0 text-slate-500">[{entry.ts}]</span>
                <span
                  className={
                    entry.level === 'alert'
                      ? 'font-semibold text-orange-300'
                      : entry.level === 'warn'
                        ? 'text-amber-300'
                        : entry.level === 'ok'
                          ? 'text-emerald-300'
                          : 'text-slate-300'
                  }
                >
                  {entry.message}
                </span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
