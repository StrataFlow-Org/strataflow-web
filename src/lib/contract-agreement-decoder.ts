import { scValToNative, xdr } from '@stellar/stellar-sdk';

export type AgreementStatusLabel =
  | 'CREATED'
  | 'FUNDED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'RESOLVED'
  | 'CANCELLED';

export type MilestoneStatusLabel = 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'DISPUTED';

export interface DecodedMilestone {
  index: number;
  description: string;
  amount: string;
  status: MilestoneStatusLabel;
  proofHash?: string;
}

export interface DecodedAgreement {
  id: string;
  onChainId: string;
  clientAddress: string;
  providerAddress: string;
  arbiterAddress: string;
  tokenAddress: string;
  totalAmount: string;
  balance: string;
  status: AgreementStatusLabel;
  deadline: string;
  createdAt: string;
  milestones: DecodedMilestone[];
}

const AGREEMENT_STATUS_BY_CODE: Record<number, AgreementStatusLabel> = {
  0: 'CREATED',
  1: 'FUNDED',
  2: 'COMPLETED',
  3: 'DISPUTED',
  4: 'RESOLVED',
  5: 'CANCELLED',
};

const MILESTONE_STATUS_BY_CODE: Record<number, MilestoneStatusLabel> = {
  0: 'PENDING',
  1: 'SUBMITTED',
  2: 'APPROVED',
  3: 'DISPUTED',
};

function unwrapNativeValue(raw: unknown): unknown {
  if (raw instanceof xdr.ScVal) {
    return scValToNative(raw as xdr.ScVal);
  }
  if (raw instanceof Map) {
    return Object.fromEntries(raw.entries());
  }
  return raw;
}

export function decodeAgreementStatus(raw: unknown): AgreementStatusLabel {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (typeof val === 'number' || typeof val === 'bigint') {
    const mapped = AGREEMENT_STATUS_BY_CODE[Number(val)];
    if (mapped) return mapped;
  }
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper in AGREEMENT_STATUS_BY_CODE) {
      return AGREEMENT_STATUS_BY_CODE[Number(upper)];
    }
    if (['CREATED', 'FUNDED', 'COMPLETED', 'DISPUTED', 'RESOLVED', 'CANCELLED'].includes(upper)) {
      return upper as AgreementStatusLabel;
    }
  }
  throw new Error(`Unsupported contract AgreementStatus: ${String(raw)}`);
}

export function decodeMilestoneStatus(raw: unknown): MilestoneStatusLabel {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (typeof val === 'number' || typeof val === 'bigint') {
    const mapped = MILESTONE_STATUS_BY_CODE[Number(val)];
    if (mapped) return mapped;
  }
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper in MILESTONE_STATUS_BY_CODE) {
      return MILESTONE_STATUS_BY_CODE[Number(upper)];
    }
    if (['PENDING', 'SUBMITTED', 'APPROVED', 'DISPUTED'].includes(upper)) {
      return upper as MilestoneStatusLabel;
    }
  }
  throw new Error(`Unsupported contract MilestoneStatus: ${String(raw)}`);
}

function unixSecondsToIso(seconds: unknown): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid contract timestamp: ${String(seconds)}`);
  }
  return new Date(num * 1000).toISOString();
}

export function decodeContractMilestone(raw: unknown, index: number): DecodedMilestone {
  const obj = unwrapNativeValue(raw) as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object') {
    throw new Error(`Invalid contract Milestone at index ${index}`);
  }
  if (obj.amount === undefined || obj.description === undefined || obj.status === undefined) {
    throw new Error(`Missing required fields in contract Milestone at index ${index}`);
  }
  const proofRaw = obj.proof_hash ?? obj.proofHash;
  const proofStr = typeof proofRaw === 'string' ? proofRaw.trim() : '';

  return {
    index,
    description: String(obj.description),
    amount: BigInt(obj.amount as bigint | number | string).toString(),
    status: decodeMilestoneStatus(obj.status),
    ...(proofStr ? { proofHash: proofStr } : {}),
  };
}

export function decodeContractAgreement(raw: unknown): DecodedAgreement {
  const obj = unwrapNativeValue(raw) as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object') {
    throw new Error('Invalid contract Agreement: expected struct map');
  }

  const idVal = obj.id;
  if (idVal === undefined || idVal === null) {
    throw new Error('Invalid contract Agreement: missing id');
  }
  const onChainId = BigInt(idVal as bigint | number | string).toString();

  const clientAddress = String(obj.client ?? '');
  const providerAddress = String(obj.provider ?? '');
  const arbiterAddress = String(obj.arbiter ?? '');
  const tokenAddress = String(obj.token ?? '');
  if (!clientAddress || !providerAddress || !arbiterAddress || !tokenAddress) {
    throw new Error('Invalid contract Agreement: missing participant or token address');
  }

  const rawMilestones = Array.isArray(obj.milestones) ? obj.milestones : [];
  const milestones = rawMilestones.map((m, idx) => decodeContractMilestone(m, idx));

  return {
    id: `onchain-${onChainId}`,
    onChainId,
    clientAddress,
    providerAddress,
    arbiterAddress,
    tokenAddress,
    totalAmount: BigInt((obj.total_amount ?? 0) as bigint | number | string).toString(),
    balance: BigInt((obj.balance ?? 0) as bigint | number | string).toString(),
    status: decodeAgreementStatus(obj.status),
    deadline: unixSecondsToIso(obj.deadline),
    createdAt: unixSecondsToIso(obj.created_at ?? obj.deadline),
    milestones,
  };
}

export function decodeContractCounter(raw: unknown): bigint {
  const unwrapped = unwrapNativeValue(raw);
  if (typeof unwrapped === 'bigint') return unwrapped;
  if (typeof unwrapped === 'number' || typeof unwrapped === 'string') {
    return BigInt(unwrapped);
  }
  throw new Error(`Invalid contract counter value: ${String(raw)}`);
}
