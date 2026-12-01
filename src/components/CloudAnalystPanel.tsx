import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSearch,
  HardDrive,
  LifeBuoy,
  ListOrdered,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CloudAnalystReport,
  FlightMeta,
  HardenedCoreEntry,
  SimulatedPhone,
} from '../types/orangebox';
import { EngineBadge } from './EngineBadge';

interface CloudAnalystPanelProps {
  flightMeta: FlightMeta;
  phones: SimulatedPhone[];
  gatewayEntries: HardenedCoreEntry[];
  gatewayRejected: number;
  report: CloudAnalystReport | null;
  syncedToCloudCount: number;
}

export const CloudAnalystPanel: React.FC<CloudAnalystPanelProps> = ({
  flightMeta,
  phones,
  gatewayEntries,
  gatewayRejected,
  report,
  syncedToCloudCount,
}) => {
  const [viewerRole, setViewerRole] = useState<'passenger' | 'rescue' | 'investigator'>('rescue');

  const identityUnlocked =
    (viewerRole === 'rescue' || viewerRole === 'investigator') &&
    flightMeta.status === 'incident';

  const identityBySeat = new Map(phones.map((p) => [p.seat, p.identity]));

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl">
      {/* Header & Role Access Simulation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-slate-200">
            Cabin Gateway & Cloud Analyst
          </h2>
          <p className="text-xs text-slate-400">
            Evidence reconstruction, rescue ranking, and integrity verification
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Auth Role:</span>
          <select
            value={viewerRole}
            onChange={(e) =>
              setViewerRole(e.target.value as 'passenger' | 'rescue' | 'investigator')
            }
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-medium text-slate-200"
          >
            <option value="passenger">passenger (standard)</option>
            <option value="rescue">rescue (privileged)</option>
            <option value="investigator">investigator (privileged)</option>
          </select>
        </div>
      </div>

      {/* Simulated Gateway + Privacy Status Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <HardDrive className="h-3.5 w-3.5 text-orange-400" />
            Cabin Gateway (Hardened Core)
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {gatewayEntries.length} signed records stored · {gatewayRejected} rejected
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            {identityUnlocked ? (
              <Eye className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-amber-400" />
            )}
            Identity Access (firestore.rules)
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {identityUnlocked
              ? `Unlocked for ${viewerRole} post-incident`
              : 'Redacted (requires rescue/investigator + incident)'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
            Cloud Sync Status
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {syncedToCloudCount > 0
              ? `${syncedToCloudCount} records synced to Firestore`
              : 'Awaiting reconnect / simulation'}
          </div>
        </div>
      </div>

      {/* Report Content */}
      {!report ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-8 text-center">
          <Sparkles className="mx-auto mb-2 h-7 w-7 text-sky-400/80" />
          <h3 className="font-display text-sm font-semibold text-slate-200">
            No Cloud Analysis Generated Yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Run <span className="font-semibold text-orange-300">2. Simulate Impact</span>, check in
            passengers, optionally destroy a phone (e.g. 14C), then click{' '}
            <span className="font-semibold text-sky-300">3. Reconnect & Run Cloud Analyst</span>.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Integrity Flags */}
          <div
            className={`rounded-xl border p-3 text-xs ${
              report.integrityFlags.length === 0
                ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                : 'border-red-500/40 bg-red-950/30 text-red-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold">
                {report.integrityFlags.length === 0 ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    All Hash Chains & Signatures Verified (0 Integrity Flags)
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 text-red-400" />
                    {report.integrityFlags.length} Integrity Flag(s) Detected
                  </>
                )}
              </span>
              <EngineBadge engine={report.engine} simulated={report.simulated} />
            </div>
            {report.integrityFlags.length > 0 && (
              <ul className="mt-2 list-inside list-disc space-y-1 font-mono text-[11px] text-red-200">
                {report.integrityFlags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Seat Map with recoveredFromNeighbor */}
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <LifeBuoy className="h-3.5 w-3.5 text-orange-400" />
              Reconstructed Seat Map ({report.seatMap.length} seats)
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {report.seatMap.map((entry) => {
                const identity = identityBySeat.get(entry.seat);
                return (
                  <div
                    key={entry.seat}
                    className={`rounded-xl border p-3 text-xs ${
                      entry.recoveredFromNeighbor
                        ? 'border-amber-500/50 bg-amber-950/20'
                        : 'border-slate-800 bg-slate-950/75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          {entry.seat}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-200">
                          {entry.status}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          conf {Math.round(entry.confidence * 100)}%
                        </span>
                      </div>
                      {entry.recoveredFromNeighbor && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/40">
                          recoveredFromNeighbor: true
                        </span>
                      )}
                    </div>

                    {identityUnlocked && identity ? (
                      <div className="mt-1.5 text-[11px] text-slate-300">
                        {identity.name} · Blood {identity.bloodType} · ICE {identity.emergencyContact}
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] italic text-slate-500">
                        Passenger identity redacted under current role/status
                      </div>
                    )}

                    <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                      evidence: {entry.evidence.slice(-3).join(', ')}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rescue Priority */}
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <ListOrdered className="h-3.5 w-3.5 text-red-400" />
              Rescue Priority Ranking
            </h3>
            <div className="space-y-1.5">
              {report.rescuePriority.map((item) => (
                <div
                  key={`${item.rank}-${item.seat}`}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-600/25 font-mono text-[11px] font-bold text-orange-300">
                    {item.rank}
                  </span>
                  <div>
                    <span className="font-semibold text-white">Seat {item.seat}: </span>
                    <span className="text-slate-300">{item.reason}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Hypotheses & Timeline */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <FileSearch className="h-3.5 w-3.5 text-sky-400" />
                Evidence-Based Hypotheses (Non-conclusive)
              </h4>
              <div className="space-y-2 text-xs">
                {report.hypotheses.map((h) => (
                  <div key={h.label} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-100">{h.label}</span>
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-sky-300">
                        {h.likelihood}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      supporting: {h.supporting.join(', ') || 'none'}
                    </div>
                    {h.contradicting.length > 0 && (
                      <div className="font-mono text-[10px] text-amber-300">
                        contradicting: {h.contradicting.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                Event Timeline & Missing Evidence
              </h4>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {report.timeline.map((t, idx) => (
                  <div key={`${t.ts}-${idx}`} className="border-l-2 border-orange-500/50 pl-2">
                    <div className="font-mono text-[10px] text-slate-400">{t.ts}</div>
                    <div className="text-slate-200">{t.event}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      sources: {t.sources.join(', ')}
                    </div>
                  </div>
                ))}
              </div>
              {report.missingEvidence.length > 0 && (
                <div className="mt-3 border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-300">Missing evidence:</span>
                  <ul className="mt-1 list-inside list-disc space-y-0.5">
                    {report.missingEvidence.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
