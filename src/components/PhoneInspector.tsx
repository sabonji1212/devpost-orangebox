import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Flame,
  Hash,
  HelpCircle,
  Lock,
  MessageSquarePlus,
  Mic,
  Send,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { SimulatedPhone } from '../types/orangebox';
import { EngineBadge } from './EngineBadge';

interface PhoneInspectorProps {
  phone: SimulatedPhone;
  flightStatus: 'normal' | 'incident';
  enableVoice: boolean;
  onSubmitCheckIn: (deviceId: string, transcript: string, source: 'text' | 'voice') => Promise<void>;
  onTamperRecord: (deviceId: string) => void;
  onToggleDestroy: (deviceId: string) => void;
  busy: boolean;
}

const SAMPLE_STATEMENTS = [
  {
    lang: 'EN',
    text: "my leg hurts, I can't stand, I'm near the exit",
  },
  {
    lang: 'FR',
    text: "J'ai mal à la jambe, je ne peux pas me lever, je suis près de la sortie",
  },
  {
    lang: 'AR',
    text: 'رجلي تؤلمني ولا أستطيع الوقوف، أنا قرب المخرج',
  },
  {
    lang: 'TRAPPED',
    text: 'I am trapped under a luggage bin, arm bleeding, need help urgently',
  },
  {
    lang: 'OK',
    text: "I'm ok, no injuries, seated near the exit",
  },
];

export const PhoneInspector: React.FC<PhoneInspectorProps> = ({
  phone,
  flightStatus,
  enableVoice,
  onSubmitCheckIn,
  onTamperRecord,
  onToggleDestroy,
  busy,
}) => {
  const [transcript, setTranscript] = useState(SAMPLE_STATEMENTS[0].text);
  const [activeTab, setActiveTab] = useState<'chain' | 'neighbors'>('chain');
  const [listening, setListening] = useState(false);

  const handleVoiceInput = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const SpeechRecognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    setListening(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      const spoken = event?.results?.[0]?.[0]?.transcript;
      if (spoken) {
        setTranscript(spoken);
        void onSubmitCheckIn(phone.deviceId, spoken, 'voice');
      }
      setListening(false);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const neighborEntries = Object.entries(phone.neighborChains);

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl">
      {/* Device Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-orange-600/20 px-2 py-0.5 font-display text-sm font-bold text-orange-300">
              Seat {phone.seat}
            </span>
            <h3 className="font-mono text-sm font-semibold text-white">{phone.deviceId}</h3>
            {phone.destroyed && (
              <span className="rounded bg-red-500/20 px-2 py-0.5 text-[11px] font-bold text-red-300">
                HARDWARE DESTROYED
              </span>
            )}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
            <Lock className="h-3 w-3 text-emerald-400" />
            Identity stored separately ({flightStatus === 'incident' ? 'incident-unlocked for rescue role only' : 'locked in normal flight'})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onTamperRecord(phone.deviceId)}
            disabled={phone.ownChain.length === 0 || phone.destroyed}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
            title="Mutate a local record payload without re-signing to test hash-chain integrity checks"
          >
            <Wrench className="h-3.5 w-3.5" />
            Tamper Test
          </button>
          <button
            type="button"
            onClick={() => onToggleDestroy(phone.deviceId)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              phone.destroyed
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            {phone.destroyed ? 'Restore Phone' : 'Destroy Phone'}
          </button>
        </div>
      </div>

      {/* Passenger Check-In Panel */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <MessageSquarePlus className="h-3.5 w-3.5 text-orange-400" />
            Emergency Check-In (On-device → Cloud fallback)
          </span>
          {phone.latestStatus && (
            <EngineBadge
              engine={phone.latestStatus.engine}
              simulated={phone.latestStatus.simulated}
              latencyMs={phone.latestStatus.latencyMs}
            />
          )}
        </div>

        {/* Multilingual Sample Presets */}
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SAMPLE_STATEMENTS.map((sample) => (
            <button
              key={sample.lang}
              type="button"
              onClick={() => setTranscript(sample.text)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-orange-500/50 hover:text-orange-200"
            >
              {sample.lang} sample
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!transcript.trim() || phone.destroyed) return;
            void onSubmitCheckIn(phone.deviceId, transcript.trim(), 'text');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={transcript}
            disabled={phone.destroyed || busy}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={
              phone.destroyed
                ? 'Phone is destroyed — cannot accept new local check-ins'
                : 'Type or speak passenger check-in in any language...'
            }
            className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-orange-500 focus:outline-none disabled:opacity-50"
          />
          {enableVoice && (
            <button
              type="button"
              disabled={phone.destroyed || busy || listening}
              onClick={handleVoiceInput}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              title="Voice check-in (Remote Config enable_voice=true)"
            >
              <Mic className={`h-3.5 w-3.5 ${listening ? 'animate-pulse text-red-400' : ''}`} />
            </button>
          )}
          <button
            type="submit"
            disabled={phone.destroyed || busy || !transcript.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            Structure & Replicate
          </button>
        </form>

        {/* Latest Detector Result */}
        {phone.latestDetector && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                {phone.latestDetector.detected ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-orange-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                )}
                Detector: {phone.latestDetector.kind.toUpperCase()} (
                {Math.round(phone.latestDetector.confidence * 100)}%)
              </span>
              <EngineBadge
                engine={phone.latestDetector.engine}
                simulated={phone.latestDetector.simulated}
                latencyMs={phone.latestDetector.latencyMs}
              />
            </div>
            <p className="mt-1 text-slate-400">{phone.latestDetector.reason}</p>
          </div>
        )}

        {/* Structured Status + Gap Check */}
        {phone.latestStatus && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-900/80 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded bg-orange-500/20 px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-orange-200">
                  status: {phone.latestStatus.status}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  urgency: {phone.latestStatus.urgency}/5
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  nearExit: {String(phone.latestStatus.nearExit)}
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                injuries: {phone.latestStatus.injuries.length ? phone.latestStatus.injuries.join(', ') : 'none stated'}
              </span>
            </div>
            <p className="text-slate-200">{phone.latestStatus.summary}</p>

            {phone.gapQuestions && phone.gapQuestions.length > 0 && (
              <div className="border-t border-slate-800 pt-2">
                <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-sky-300">
                  <HelpCircle className="h-3 w-3" />
                  Gap Check Follow-up Questions
                </div>
                <ul className="list-inside list-disc space-y-0.5 text-[11px] text-slate-300">
                  {phone.gapQuestions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Hash Chain & Neighbor Copies Tabs */}
      <div>
        <div className="mb-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('chain')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              activeTab === 'chain'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Local Hash Chain ({phone.ownChain.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('neighbors')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              activeTab === 'neighbors'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Neighbor Copies Held ({neighborEntries.length})
          </button>
        </div>

        {activeTab === 'chain' ? (
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {phone.ownChain.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                No sealed records yet. Log a cruise window or simulate an impact.
              </div>
            ) : (
              [...phone.ownChain].reverse().map((rec) => (
                <div
                  key={rec.recordId}
                  className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-orange-300">
                      #{rec.seq} · {rec.recordId} · {rec.type}
                    </span>
                    <span className="text-slate-500">{rec.ts.slice(11, 23)}Z</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Hash className="h-2.5 w-2.5" />
                      prev: {rec.prevHash === 'GENESIS' ? 'GENESIS' : `${rec.prevHash.slice(0, 10)}…`}
                    </span>
                    <span>hash: {rec.hash.slice(0, 12)}…</span>
                    <span>sig: {rec.sig.slice(0, 10)}…</span>
                  </div>
                  <pre className="mt-1.5 overflow-x-auto text-[10px] text-slate-300">
                    {JSON.stringify(rec.payload)}
                  </pre>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {neighborEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                <AlertCircle className="mx-auto mb-1 h-4 w-4 text-slate-600" />
                No neighbor copies stored yet. Replication starts only on incident detection.
              </div>
            ) : (
              neighborEntries.map(([originId, records]) => (
                <div
                  key={originId}
                  className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-emerald-300">
                      Neighbor {originId} (Seat {records[0]?.seat ?? '?'})
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {records.length} verified records (seq {records[0]?.seq}..{records[records.length - 1]?.seq})
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    lastHash: {records[records.length - 1]?.hash.slice(0, 18)}…
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
};
