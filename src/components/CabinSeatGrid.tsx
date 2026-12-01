import React from 'react';
import { Flame, Link2, ShieldCheck, Skull, Smartphone, Users } from 'lucide-react';
import { SimulatedPhone } from '../types/orangebox';
import { EngineBadge } from './EngineBadge';

interface CabinSeatGridProps {
  phones: SimulatedPhone[];
  selectedDeviceId: string;
  onSelectPhone: (deviceId: string) => void;
  onToggleDestroyPhone: (deviceId: string) => void;
}

export const CabinSeatGrid: React.FC<CabinSeatGridProps> = ({
  phones,
  selectedDeviceId,
  onSelectPhone,
  onToggleDestroyPhone,
}) => {
  const countNeighborsHolding = (targetDeviceId: string): number =>
    phones.filter(
      (p) =>
        p.deviceId !== targetDeviceId &&
        !p.destroyed &&
        (p.neighborChains[targetDeviceId]?.length ?? 0) > 0
    ).length;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-slate-200">
            Cabin Seat View — Simulated Passenger Phones
          </h2>
          <p className="text-xs text-slate-400">
            Select a seat to check in, inspect its local hash chain, or destroy the phone to test neighbor recovery.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5">
            <Users className="h-3 w-3 text-orange-400" />
            {phones.filter((p) => !p.destroyed).length}/{phones.length} Phones Intact
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {phones.map((phone) => {
          const isSelected = phone.deviceId === selectedDeviceId;
          const neighborCopies = countNeighborsHolding(phone.deviceId);
          const status = phone.latestStatus?.status;
          const detectedIncident = phone.latestDetector?.detected || phone.confirmedByNeighbors;

          return (
            <div
              key={phone.deviceId}
              onClick={() => onSelectPhone(phone.deviceId)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPhone(phone.deviceId);
                }
              }}
              className={`group relative cursor-pointer rounded-xl border p-3.5 text-left transition ${
                phone.destroyed
                  ? isSelected
                    ? 'border-red-500/80 bg-red-950/35 ring-1 ring-red-500/40'
                    : 'border-red-900/60 bg-slate-950/80 hover:border-red-700/70'
                  : isSelected
                    ? 'border-orange-500 bg-slate-800/90 ring-1 ring-orange-500/50'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900/90'
              }`}
            >
              {/* Header Row */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-8 w-10 items-center justify-center rounded-lg font-display text-sm font-bold ${
                      phone.destroyed
                        ? 'bg-red-950 text-red-300 ring-1 ring-red-700/60'
                        : 'bg-orange-600/20 text-orange-300 ring-1 ring-orange-500/40'
                    }`}
                  >
                    {phone.seat}
                  </span>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-slate-200">
                        {phone.deviceId}
                      </span>
                      {phone.destroyed && (
                        <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-300">
                          <Skull className="h-2.5 w-2.5" />
                          Destroyed
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {phone.ownChain.length} local record{phone.ownChain.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleDestroyPhone(phone.deviceId);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    phone.destroyed
                      ? 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/25'
                  }`}
                  title={
                    phone.destroyed
                      ? 'Restore simulated phone hardware'
                      : 'Simulate phone destruction in accident'
                  }
                >
                  {phone.destroyed ? (
                    <>
                      <Smartphone className="h-3 w-3" />
                      Restore
                    </>
                  ) : (
                    <>
                      <Flame className="h-3 w-3" />
                      Destroy phone
                    </>
                  )}
                </button>
              </div>

              {/* Status & Engine Badges */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {status ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                      status === 'ok'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : status === 'trapped'
                          ? 'bg-red-500/25 text-red-200'
                          : 'bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {status} · U{phone.latestStatus?.urgency}
                  </span>
                ) : detectedIncident ? (
                  <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-[11px] font-semibold text-orange-300">
                    {phone.confirmedByNeighbors && !phone.latestDetector?.detected
                      ? 'Confirmed by 2+ neighbors'
                      : `Impact (${Math.round((phone.latestDetector?.confidence ?? 0.9) * 100)}%)`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    Opted in · Standby
                  </span>
                )}

                {phone.latestStatus && (
                  <EngineBadge
                    engine={phone.latestStatus.engine}
                    simulated={phone.latestStatus.simulated}
                  />
                )}
                {!phone.latestStatus && phone.latestDetector && (
                  <EngineBadge
                    engine={phone.latestDetector.engine}
                    simulated={phone.latestDetector.simulated}
                  />
                )}
              </div>

              {/* Neighbor Backup Bar */}
              <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px]">
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Link2 className="h-3 w-3 text-slate-500" />
                  {neighborCopies > 0 ? (
                    <span className={phone.destroyed ? 'font-semibold text-emerald-300' : 'text-slate-300'}>
                      {phone.destroyed
                        ? `Survives on ${neighborCopies} neighbor${neighborCopies > 1 ? 's' : ''}`
                        : `Backed up on ${neighborCopies} neighbor${neighborCopies > 1 ? 's' : ''}`}
                    </span>
                  ) : (
                    <span>No neighbor copies yet (normal flight)</span>
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
