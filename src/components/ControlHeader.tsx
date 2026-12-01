import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CloudUpload,
  Cpu,
  Plane,
  Radio,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Smartphone,
  Waves,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { FlightMeta, RemoteConfigValues } from '../types/orangebox';

interface ControlHeaderProps {
  flightMeta: FlightMeta;
  airplaneMode: boolean;
  onToggleAirplaneMode: () => void;
  forceOnDeviceUnavailable: boolean;
  onToggleForceCloud: () => void;
  firebaseConfigured: boolean;
  remoteConfig: RemoteConfigValues;
  remoteConfigSource: 'remote_config' | 'defaults';
  onUpdateRemoteConfig: (next: RemoteConfigValues) => void;
  busyAction: string | null;
  onSimulateCruise: () => void;
  onSimulateTurbulence: () => void;
  onSimulateDrop: () => void;
  onSimulateImpact: () => void;
  onReconnectAndAnalyze: () => void;
  onReset: () => void;
}

export const ControlHeader: React.FC<ControlHeaderProps> = ({
  flightMeta,
  airplaneMode,
  onToggleAirplaneMode,
  forceOnDeviceUnavailable,
  onToggleForceCloud,
  firebaseConfigured,
  remoteConfig,
  remoteConfigSource,
  onUpdateRemoteConfig,
  busyAction,
  onSimulateCruise,
  onSimulateTurbulence,
  onSimulateDrop,
  onSimulateImpact,
  onReconnectAndAnalyze,
  onReset,
}) => {
  const [showConfig, setShowConfig] = useState(false);

  return (
    <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur">
      {/* Prototype disclaimer strip */}
      <div className="border-b border-orange-500/20 bg-orange-950/40 px-4 py-1.5 text-center text-xs text-orange-200/90">
        <span className="font-semibold text-orange-300">SIMULATED PROTOTYPE:</span> All aircraft,
        flight, passenger, and sensor data is simulated. Orangebox is a research prototype and not a
        certified flight recorder (FDR/CVR) or safety system.
      </div>

      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand & Flight Metadata */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 shadow-lg shadow-orange-600/25">
              <Activity className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-lg font-bold tracking-tight text-white">
                  Orangebox
                </h1>
                <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                  {flightMeta.flightId}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    flightMeta.status === 'incident'
                      ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/50'
                      : 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                  }`}
                >
                  <Plane className="h-3 w-3" />
                  {flightMeta.status === 'incident' ? 'INCIDENT ACTIVE' : 'NORMAL FLIGHT'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Software flight recorder · Hybrid AI ({remoteConfig.cloud_model}) ·{' '}
                {firebaseConfigured ? (
                  <span className="text-emerald-400">Live Firebase Connected</span>
                ) : (
                  <span className="text-amber-300">Local Simulation Mode (Crypto + AI Fallback)</span>
                )}
              </p>
            </div>
          </div>

          {/* Runtime Switches */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleAirplaneMode}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                airplaneMode
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
              title="Toggle offline Airplane Mode for passenger phones"
            >
              {airplaneMode ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
              {airplaneMode ? 'Airplane Mode: ON (Offline)' : 'Link: ONLINE'}
            </button>

            <button
              type="button"
              onClick={onToggleForceCloud}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                forceOnDeviceUnavailable
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
              title="Force on-device Nano unavailable to verify cloud schema fallback"
            >
              <Cpu className="h-3.5 w-3.5" />
              {forceOnDeviceUnavailable ? 'Nano Forced Unavailable (Cloud Fallback)' : 'Prefer On-Device Nano'}
            </button>

            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Remote Config (v{remoteConfig.rules_version})
            </button>

            <button
              type="button"
              onClick={onReset}
              disabled={Boolean(busyAction)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Simulation Action Toolbar */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Flight Simulator:
          </span>

          <button
            type="button"
            onClick={onSimulateCruise}
            disabled={Boolean(busyAction)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <Radio className="h-3.5 w-3.5 text-emerald-400" />
            1. Log Cruise Window
          </button>

          <button
            type="button"
            onClick={onSimulateTurbulence}
            disabled={Boolean(busyAction)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <Waves className="h-3.5 w-3.5 text-sky-400" />
            Test Turbulence
          </button>

          <button
            type="button"
            onClick={onSimulateDrop}
            disabled={Boolean(busyAction)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <Smartphone className="h-3.5 w-3.5 text-amber-400" />
            Test Dropped Phone
          </button>

          <button
            type="button"
            onClick={onSimulateImpact}
            disabled={Boolean(busyAction)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-orange-600/30 hover:bg-orange-500 disabled:opacity-50"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {busyAction === 'impact' ? 'Detecting & Replicating...' : '2. Simulate Impact'}
          </button>

          <button
            type="button"
            onClick={onReconnectAndAnalyze}
            disabled={Boolean(busyAction)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-sky-600/30 hover:bg-sky-500 disabled:opacity-50"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            {busyAction === 'analyst' ? 'Merging & Analyzing...' : '3. Reconnect & Run Cloud Analyst'}
          </button>
        </div>

        {/* Remote Config Drawer */}
        {showConfig && (
          <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-950/90 p-3 text-xs">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <ShieldAlert className="h-4 w-4 text-orange-400" />
                Firebase Remote Config Parameters ({remoteConfigSource === 'remote_config' ? 'Live' : 'In-app Defaults'})
              </div>
              <span className="text-[11px] text-slate-400">
                Pre-filter avoids calling Gemini Nano during normal flight
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">impact_peak_g</span>
                <input
                  type="number"
                  step="0.5"
                  value={remoteConfig.impact_peak_g}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      impact_peak_g: Number(e.target.value) || 4.0,
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">freefall_ms</span>
                <input
                  type="number"
                  step="50"
                  value={remoteConfig.freefall_ms}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      freefall_ms: Number(e.target.value) || 300,
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">window_ms</span>
                <input
                  type="number"
                  step="250"
                  value={remoteConfig.window_ms}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      window_ms: Number(e.target.value) || 1000,
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">replication_fanout</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={remoteConfig.replication_fanout}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      replication_fanout: Number(e.target.value) || 8,
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">enable_voice</span>
                <select
                  value={String(remoteConfig.enable_voice)}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      enable_voice: e.target.value === 'true',
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                >
                  <option value="false">false</option>
                  <option value="true">true</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">rules_version</span>
                <input
                  type="text"
                  value={remoteConfig.rules_version}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      rules_version: e.target.value || '1',
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-mono text-[11px] text-slate-400">cloud_model</span>
                <input
                  type="text"
                  value={remoteConfig.cloud_model}
                  onChange={(e) =>
                    onUpdateRemoteConfig({
                      ...remoteConfig,
                      cloud_model: e.target.value || 'gemini-3.8-flash',
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
