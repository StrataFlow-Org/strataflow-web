'use client';

import React from 'react';
import { Radio } from 'lucide-react';

export interface OnChainFallbackNoticeProps {
  className?: string;
}

export function OnChainFallbackNotice({ className = '' }: OnChainFallbackNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-6 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2.5 ${className}`.trim()}
    >
      <Radio className="w-4 h-4 text-amber-400 shrink-0" />
      <div>
        <span className="font-semibold">On-chain only, indexer offline</span>
        <span className="text-amber-200/80 ml-1.5">
          &mdash; reading agreement state directly from the Soroban contract via read-only simulation.
        </span>
      </div>
    </div>
  );
}
