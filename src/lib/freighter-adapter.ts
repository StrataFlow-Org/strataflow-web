import {
  getAddress,
  getNetwork,
  isAllowed,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api';
import { WalletGuard } from './wallet-guard';

export interface FreighterApiErrorLike {
  code?: number;
  message?: string;
}

export interface FreighterV6Like {
  isConnected: () => Promise<{ isConnected: boolean; error?: FreighterApiErrorLike }>;
  isAllowed: () => Promise<{ isAllowed: boolean; error?: FreighterApiErrorLike }>;
  requestAccess: () => Promise<{ address: string; error?: FreighterApiErrorLike }>;
  getAddress: () => Promise<{ address: string; error?: FreighterApiErrorLike }>;
  getNetwork: () => Promise<{ network: string; networkPassphrase: string; error?: FreighterApiErrorLike }>;
  signTransaction: (
    transactionXdr: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<{ signedTxXdr: string; signerAddress: string; error?: FreighterApiErrorLike }>;
}

export const defaultFreighterApi: FreighterV6Like = {
  isConnected,
  isAllowed,
  requestAccess,
  getAddress,
  getNetwork,
  signTransaction,
};

export function formatFreighterError(error: unknown, fallback: string): string {
  if (!error) return fallback;
  if (typeof error === 'string') return error.trim() || fallback;
  if (typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

export function normalizeFreighterNetwork(network?: string, networkPassphrase?: string): string {
  const upper = (network || '').trim().toUpperCase();
  if (upper === 'PUBLIC' || upper === 'MAINNET') return 'MAINNET';
  if (upper === 'FUTURENET') return 'FUTURENET';
  if (upper === 'TESTNET') return 'TESTNET';
  const pass = (networkPassphrase || '').toLowerCase();
  if (pass.includes('public global stellar network')) return 'MAINNET';
  if (pass.includes('future network')) return 'FUTURENET';
  return upper || 'TESTNET';
}

export type FreighterConnectOutcome =
  | { status: 'unavailable' }
  | { status: 'connected'; address: string; network: string; networkPassphrase: string };

export async function connectFreighter(api: FreighterV6Like = defaultFreighterApi): Promise<FreighterConnectOutcome> {
  const conn = await api.isConnected();
  if (conn.error || !conn.isConnected) {
    return { status: 'unavailable' };
  }
  const access = await api.requestAccess();
  const address = WalletGuard.sanitizeAddress(access.address);
  if (access.error || !address || !WalletGuard.isValidPublicKey(address)) {
    throw new Error(formatFreighterError(access.error, 'Wallet connection cancelled or rejected by user'));
  }
  const net = await api.getNetwork();
  if (net.error) {
    throw new Error(formatFreighterError(net.error, 'Failed to detect Freighter network'));
  }
  return {
    status: 'connected',
    address,
    network: normalizeFreighterNetwork(net.network, net.networkPassphrase),
    networkPassphrase: net.networkPassphrase || '',
  };
}

export async function syncFreighterSession(
  savedAddress: string,
  api: FreighterV6Like = defaultFreighterApi
): Promise<{ address: string; network: string } | null> {
  try {
    const conn = await api.isConnected();
    if (conn.error || !conn.isConnected) return null;
    const allowed = await api.isAllowed();
    if (allowed.error || !allowed.isAllowed) return null;
    const addrRes = await api.getAddress();
    const activeAddr = WalletGuard.sanitizeAddress(addrRes.address);
    const resolvedAddress = WalletGuard.isValidPublicKey(activeAddr) ? activeAddr : savedAddress;
    const net = await api.getNetwork();
    const resolvedNetwork = net.error
      ? 'TESTNET'
      : normalizeFreighterNetwork(net.network, net.networkPassphrase);
    return { address: resolvedAddress, network: resolvedNetwork };
  } catch {
    return null;
  }
}

export async function signTransactionWithFreighter(
  xdr: string,
  opts: { networkPassphrase: string; address?: string },
  api: FreighterV6Like = defaultFreighterApi
): Promise<string> {
  const result = await api.signTransaction(xdr, {
    networkPassphrase: opts.networkPassphrase,
    ...(opts.address ? { address: opts.address } : {}),
  });
  if (result.error || !result.signedTxXdr) {
    throw new Error(
      formatFreighterError(result.error, 'Transaction signing was rejected by user in Freighter')
    );
  }
  return result.signedTxXdr;
}
