import React from 'react';
import { Cloud, Cpu } from 'lucide-react';
import { EngineSource } from '../types/orangebox';

interface EngineBadgeProps {
  engine: EngineSource;
  simulated?: boolean;
  latencyMs?: number;
  className?: string;
}

export const EngineBadge: React.FC<EngineBadgeProps> = ({
  engine,
  simulated,
  latencyMs,
  className = '',
}) => {
  const isOnDevice = engine === 'on_device';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-tight ${
        isOnDevice
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
          : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
      } ${className}`}
      title={
        simulated
          ? `${isOnDevice ? 'On-device' : 'Cloud'} (local prototype simulation)`
          : `${isOnDevice ? 'On-device Gemini Nano' : 'Cloud Gemini'} via Firebase AI Logic`
      }
    >
      {isOnDevice ? <Cpu className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
      <span>{isOnDevice ? 'On-device' : 'Cloud'}</span>
      {simulated && <span className="opacity-70">· sim</span>}
      {typeof latencyMs === 'number' && (
        <span className="font-mono text-[10px] opacity-75">{latencyMs}ms</span>
      )}
    </span>
  );
};
