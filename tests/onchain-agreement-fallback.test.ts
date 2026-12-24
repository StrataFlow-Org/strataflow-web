import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Address, Keypair, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { DEFAULT_API_BASE_URL, apiClient, getApiBaseUrl } from '../src/lib/api-client';
import {
  decodeAgreementStatus,
  decodeContractAgreement,
  decodeContractCounter,
  decodeMilestoneStatus,
} from '../src/lib/contract-agreement-decoder';
import {
  DEFAULT_SIMULATION_SOURCE,
  OnChainAgreementReader,
  SimulationRunner,
  ZERO_CONTRACT_PLACEHOLDER,
  loadAgreementWithFallback,
  resolveActiveContractId,
} from '../src/lib/onchain-agreement-reader';
import { OnChainFallbackNotice } from '../src/components/OnChainFallbackNotice';

function buildContractAgreementScVal(params: {
  id: bigint;
  client: string;
  provider: string;
  arbiter: string;
  token: string;
  totalAmount: bigint;
  balance: bigint;
  status: number;
  deadline: bigint;
  createdAt: bigint;
  milestones: Array<{
    description: string;
    amount: bigint;
    status: number;
    proofHash: string;
  }>;
}): xdr.ScVal {
  const milestoneVals = params.milestones.map((m) =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('amount'),
        val: nativeToScVal(m.amount, { type: 'i128' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('description'),
        val: xdr.ScVal.scvString(m.description),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('proof_hash'),
        val: xdr.ScVal.scvString(m.proofHash),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('status'),
        val: nativeToScVal(m.status, { type: 'u32' }),
      }),
    ])
  );

  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('arbiter'), val: new Address(params.arbiter).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('balance'), val: nativeToScVal(params.balance, { type: 'i128' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('client'), val: new Address(params.client).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('created_at'), val: nativeToScVal(params.createdAt, { type: 'u64' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('deadline'), val: nativeToScVal(params.deadline, { type: 'u64' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('id'), val: nativeToScVal(params.id, { type: 'u64' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('milestones'), val: xdr.ScVal.scvVec(milestoneVals) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('provider'), val: new Address(params.provider).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('status'), val: nativeToScVal(params.status, { type: 'u32' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('token'), val: new Address(params.token).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('total_amount'), val: nativeToScVal(params.totalAmount, { type: 'i128' }) }),
  ]);
}

describe('Contract Agreement Decoder & On-Chain Fallback Tests', () => {
  const client = Keypair.random().publicKey();
  const provider = Keypair.random().publicKey();
  const arbiter = Keypair.random().publicKey();
  const token = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
  const contractId = 'CDXVD3AA43SE2D52ZBJSH3RDKAPOYG6OCDAZGSQD6M5TCBQIG3HTLY6J';

  it('aligns default API base URL with .env.example port 3001', () => {
    const prev = process.env.NEXT_PUBLIC_API_URL;
    delete process.env.NEXT_PUBLIC_API_URL;
    try {
      assert.equal(DEFAULT_API_BASE_URL, 'http://localhost:3001');
      assert.equal(getApiBaseUrl(), 'http://localhost:3001');
    } finally {
      if (prev !== undefined) process.env.NEXT_PUBLIC_API_URL = prev;
    }
  });

  it('decodes raw Soroban ScVal Agreement struct and scValToNative output accurately', () => {
    const scVal = buildContractAgreementScVal({
      id: 7n,
      client,
      provider,
      arbiter,
      token,
      totalAmount: 50_000_000n,
      balance: 30_000_000n,
      status: 1, // Funded
      deadline: 1_800_000_000n,
      createdAt: 1_799_000_000n,
      milestones: [
        {
          description: 'Architecture & Spec',
          amount: 20_000_000n,
          status: 2, // Approved
          proofHash: 'ipfs://QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
        },
        {
          description: 'Implementation',
          amount: 30_000_000n,
          status: 1, // Submitted
          proofHash: '',
        },
      ],
    });

    const fromRaw = decodeContractAgreement(scVal);
    const fromNative = decodeContractAgreement(scValToNative(scVal));

    assert.deepEqual(fromRaw, fromNative);
    assert.equal(fromRaw.id, 'onchain-7');
    assert.equal(fromRaw.onChainId, '7');
    assert.equal(fromRaw.clientAddress, client);
    assert.equal(fromRaw.providerAddress, provider);
    assert.equal(fromRaw.arbiterAddress, arbiter);
    assert.equal(fromRaw.tokenAddress, token);
    assert.equal(fromRaw.totalAmount, '50000000');
    assert.equal(fromRaw.balance, '30000000');
    assert.equal(fromRaw.status, 'FUNDED');
    assert.equal(fromRaw.deadline, new Date(1_800_000_000 * 1000).toISOString());
    assert.equal(fromRaw.createdAt, new Date(1_799_000_000 * 1000).toISOString());
    assert.equal(fromRaw.milestones.length, 2);
    assert.deepEqual(fromRaw.milestones[0], {
      index: 0,
      description: 'Architecture & Spec',
      amount: '20000000',
      status: 'APPROVED',
      proofHash: 'ipfs://QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
    });
    assert.deepEqual(fromRaw.milestones[1], {
      index: 1,
      description: 'Implementation',
      amount: '30000000',
      status: 'SUBMITTED',
    });
  });

  it('maps every AgreementStatus (0-5) and MilestoneStatus (0-3) variant', () => {
    assert.equal(decodeAgreementStatus(0), 'CREATED');
    assert.equal(decodeAgreementStatus(1), 'FUNDED');
    assert.equal(decodeAgreementStatus(2), 'COMPLETED');
    assert.equal(decodeAgreementStatus(3), 'DISPUTED');
    assert.equal(decodeAgreementStatus(4), 'RESOLVED');
    assert.equal(decodeAgreementStatus(5), 'CANCELLED');
    assert.equal(decodeMilestoneStatus(0), 'PENDING');
    assert.equal(decodeMilestoneStatus(1), 'SUBMITTED');
    assert.equal(decodeMilestoneStatus(2), 'APPROVED');
    assert.equal(decodeMilestoneStatus(3), 'DISPUTED');
    assert.equal(decodeContractCounter(nativeToScVal(12n, { type: 'u64' })), 12n);
  });

  it('falls back to Soroban simulateTransaction (get_counter / get_agreement) when API is down', async () => {
    const calls: Array<{ sender: string; contractId: string; method: string }> = [];
    const unfundedWallet = Keypair.random().publicKey();

    const agreement1 = buildContractAgreementScVal({
      id: 1n,
      client,
      provider,
      arbiter,
      token,
      totalAmount: 100_000_000n,
      balance: 100_000_000n,
      status: 1,
      deadline: 1_805_000_000n,
      createdAt: 1_800_000_000n,
      milestones: [{ description: 'Milestone 1', amount: 100_000_000n, status: 0, proofHash: '' }],
    });
    const agreement2 = buildContractAgreementScVal({
      id: 2n,
      client: Keypair.random().publicKey(),
      provider,
      arbiter,
      token,
      totalAmount: 25_000_000n,
      balance: 0n,
      status: 2,
      deadline: 1_806_000_000n,
      createdAt: 1_801_000_000n,
      milestones: [{ description: 'Done', amount: 25_000_000n, status: 2, proofHash: 'bafy123' }],
    });

    const mockPipeline: SimulationRunner = {
      async simulateTransaction(senderAddress, targetContract, method, args = []) {
        calls.push({ sender: senderAddress, contractId: targetContract, method });
        if (senderAddress === unfundedWallet) {
          return { isSuccess: false, error: 'Account not found' };
        }
        if (method === 'get_counter') {
          return { isSuccess: true, result: 2n };
        }
        if (method === 'get_agreement') {
          const id = scValToNative(args[0]) as bigint;
          if (id === 1n) return { isSuccess: true, result: scValToNative(agreement1) };
          if (id === 2n) return { isSuccess: true, result: scValToNative(agreement2) };
        }
        return { isSuccess: false, error: 'Agreement not found' };
      },
    };

    assert.equal(resolveActiveContractId(ZERO_CONTRACT_PLACEHOLDER), contractId);
    const reader = new OnChainAgreementReader({ pipeline: mockPipeline, contractId });

    // Point API client to an offline port so HTTP fails naturally
    const prevApi = process.env.NEXT_PUBLIC_API_URL;
    process.env.NEXT_PUBLIC_API_URL = 'http://127.0.0.1:59999';
    try {
      const detail = await loadAgreementWithFallback('1', {
        apiGet: (ep) => apiClient.get<ReturnType<typeof decodeContractAgreement>>(ep),
        reader,
        viewerAddress: unfundedWallet,
      });
      assert.equal(detail.isFallback, true);
      assert.equal(detail.data?.onChainId, '1');
      assert.equal(detail.data?.totalAmount, '100000000');
      assert.ok(calls.some((c) => c.sender === DEFAULT_SIMULATION_SOURCE && c.method === 'get_agreement'));

      const list = await reader.listAgreements({ statusFilter: 'FUNDED', roleFilter: 'CLIENT', viewerAddress: client });
      assert.equal(list?.length, 1);
      assert.equal(list?.[0].onChainId, '1');
    } finally {
      if (prevApi !== undefined) process.env.NEXT_PUBLIC_API_URL = prevApi;
      else delete process.env.NEXT_PUBLIC_API_URL;
    }
  });

  it('renders the "on-chain only, indexer offline" notice banner', () => {
    const html = renderToStaticMarkup(React.createElement(OnChainFallbackNotice));
    assert.ok(html.toLowerCase().includes('on-chain only, indexer offline'));
  });
});
