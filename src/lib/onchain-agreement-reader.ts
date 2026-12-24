import { xdr, scValToNative } from '@stellar/stellar-sdk';
import { EnvLoader } from './env-loader';
import { SorobanSimulationResult, SorobanTxPipeline, sorobanPipeline } from './soroban-tx';
import { ApiResponse, apiClient } from './api-client';
import { DecodedAgreement, decodeContractAgreement } from './contract-agreement-decoder';

export const ZERO_CONTRACT_PLACEHOLDER =
  'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';

export const DEFAULT_SIMULATION_SOURCE =
  'GBWFZHBYEKF5MR2MHW7JAZX6ZRI2PKKBL6IALEMJSBMU4JMDSIB34KP5';

export interface SimulationRunner {
  simulateTransaction(
    senderAddress: string,
    contractId: string,
    method: string,
    args?: xdr.ScVal[]
  ): Promise<SorobanSimulationResult>;
}

export interface ListOnChainAgreementsOptions {
  limit?: number;
  statusFilter?: string;
  roleFilter?: 'ALL' | 'CLIENT' | 'PROVIDER' | 'ARBITER';
  viewerAddress?: string;
}

export interface AgreementFallbackResult<T> {
  data: T | null;
  isFallback: boolean;
}

export function resolveActiveContractId(explicitContractId?: string): string {
  if (explicitContractId && explicitContractId !== ZERO_CONTRACT_PLACEHOLDER) {
    return explicitContractId;
  }
  return EnvLoader.getContractId();
}

export class OnChainAgreementReader {
  private readonly pipeline: SimulationRunner;
  private readonly contractId?: string;
  private readonly defaultSource: string;

  constructor(options?: {
    pipeline?: SimulationRunner;
    contractId?: string;
    defaultSource?: string;
  }) {
    this.pipeline = options?.pipeline ?? sorobanPipeline;
    this.contractId = options?.contractId;
    this.defaultSource = options?.defaultSource ?? DEFAULT_SIMULATION_SOURCE;
  }

  private get targetContractId(): string {
    return resolveActiveContractId(this.contractId);
  }

  private async simulateReadOnly(
    method: string,
    args: xdr.ScVal[] = [],
    callerAddress?: string
  ): Promise<SorobanSimulationResult> {
    const primarySource = callerAddress?.trim() || this.defaultSource;
    const first = await this.pipeline.simulateTransaction(
      primarySource,
      this.targetContractId,
      method,
      args
    );

    if (!first.isSuccess && primarySource !== this.defaultSource) {
      return this.pipeline.simulateTransaction(
        this.defaultSource,
        this.targetContractId,
        method,
        args
      );
    }

    return first;
  }

  public async getCounter(callerAddress?: string): Promise<bigint | null> {
    const sim = await this.simulateReadOnly('get_counter', [], callerAddress);
    if (!sim.isSuccess || sim.result === undefined || sim.result === null) {
      return null;
    }
    try {
      const val =
        sim.result instanceof xdr.ScVal
          ? scValToNative(sim.result as xdr.ScVal)
          : sim.result;
      return BigInt(val as bigint | number | string);
    } catch {
      return null;
    }
  }

  public async getAgreement(
    agreementId: bigint | number | string,
    callerAddress?: string
  ): Promise<DecodedAgreement | null> {
    let parsedId: bigint;
    try {
      parsedId = BigInt(String(agreementId).trim());
      if (parsedId < 0n) return null;
    } catch {
      return null;
    }

    const args = [SorobanTxPipeline.encodeU64(parsedId)];
    const sim = await this.simulateReadOnly('get_agreement', args, callerAddress);
    if (!sim.isSuccess || sim.result === undefined || sim.result === null) {
      return null;
    }
    try {
      return decodeContractAgreement(sim.result);
    } catch {
      return null;
    }
  }

  public async listAgreements(
    options: ListOnChainAgreementsOptions = {}
  ): Promise<DecodedAgreement[] | null> {
    const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
    const counter = await this.getCounter(options.viewerAddress);
    if (counter === null) return null;
    if (counter === 0n) return [];

    const ids: bigint[] = [];
    for (let id = counter; id >= 1n && ids.length < limit; id -= 1n) {
      ids.push(id);
    }

    const fetched: DecodedAgreement[] = [];
    const batchSize = 5;
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((id) => this.getAgreement(id, options.viewerAddress))
      );
      for (const item of results) {
        if (item) fetched.push(item);
      }
    }

    return fetched.filter((ag) => {
      if (options.statusFilter && options.statusFilter !== 'ALL' && ag.status !== options.statusFilter) {
        return false;
      }
      if (options.viewerAddress && options.roleFilter && options.roleFilter !== 'ALL') {
        if (options.roleFilter === 'CLIENT' && ag.clientAddress !== options.viewerAddress) return false;
        if (options.roleFilter === 'PROVIDER' && ag.providerAddress !== options.viewerAddress) return false;
        if (options.roleFilter === 'ARBITER' && ag.arbiterAddress !== options.viewerAddress) return false;
      }
      return true;
    });
  }
}

export const onChainAgreementReader = new OnChainAgreementReader();

export async function loadAgreementWithFallback<T = DecodedAgreement>(
  onChainId: string,
  options?: {
    apiGet?: (endpoint: string) => Promise<ApiResponse<T>>;
    reader?: OnChainAgreementReader;
    viewerAddress?: string;
  }
): Promise<AgreementFallbackResult<T>> {
  const apiGet = options?.apiGet ?? apiClient.get;
  const reader = options?.reader ?? onChainAgreementReader;
  const res = await apiGet(`/api/agreements/${onChainId}`);
  if (res.success && res.data) {
    return { data: res.data, isFallback: false };
  }
  const onChain = await reader.getAgreement(onChainId, options?.viewerAddress);
  return { data: (onChain as unknown as T) ?? null, isFallback: onChain !== null };
}
