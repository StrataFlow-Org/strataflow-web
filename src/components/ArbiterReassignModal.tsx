"use client";
import React, { useState } from 'react';
import { isValidStellarAddress } from '../lib/stellar';

export interface ArbiterReassignModalProps {
  isOpen: boolean;
  currentArbiter?: string;
  clientAddress?: string;
  providerAddress?: string;
  isSubmitting?: boolean;
  onReassign: (newArbiter: string) => void;
  onClose: () => void;
}

export function validateNewArbiterAddress(
  candidate: string,
  currentArbiter?: string,
  clientAddress?: string,
  providerAddress?: string
): string | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  if (!isValidStellarAddress(trimmed)) {
    return 'Enter a valid Stellar G... public key address.';
  }
  if (currentArbiter && trimmed === currentArbiter) {
    return 'New arbiter must differ from the current arbiter.';
  }
  if (clientAddress && trimmed === clientAddress) {
    return 'Arbiter cannot be the agreement client.';
  }
  if (providerAddress && trimmed === providerAddress) {
    return 'Arbiter cannot be the agreement provider.';
  }
  return null;
}

export const ArbiterReassignModal: React.FC<ArbiterReassignModalProps> = ({
  isOpen,
  currentArbiter,
  clientAddress,
  providerAddress,
  isSubmitting = false,
  onReassign,
  onClose,
}) => {
  const [addr, setAddr] = useState('');
  if (!isOpen) return null;

  const trimmed = addr.trim();
  const validationError = validateNewArbiterAddress(
    trimmed,
    currentArbiter,
    clientAddress,
    providerAddress
  );
  const canSubmit = Boolean(trimmed) && !validationError && !isSubmitting;

  const handleClose = () => {
    setAddr('');
    onClose();
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    onReassign(trimmed);
    setAddr('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <h3 className="text-base font-bold text-white mb-2">Reassign Arbiter</h3>
        <p className="text-xs text-slate-400 mb-3">
          Propose a new impartial Stellar address to replace the current arbiter. Requires client and provider authorization.
        </p>
        <input
          type="text"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          placeholder="New Arbiter G... address"
          disabled={isSubmitting}
          className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white mb-2 focus:outline-none focus:border-blue-500 font-mono disabled:opacity-50"
        />
        {validationError && (
          <p className="text-[11px] text-rose-400 mb-3" role="alert">
            {validationError}
          </p>
        )}
        <div className="flex gap-3 mt-2">
          <button
            onClick={handleClose}
            disabled={isSubmitting}
            className="flex-1 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold disabled:opacity-40 hover:bg-blue-500"
          >
            Reassign
          </button>
        </div>
      </div>
    </div>
  );
};
