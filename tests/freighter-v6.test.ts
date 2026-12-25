import { test } from 'node:test';
import assert from 'node:assert';
import { Keypair } from '@stellar/stellar-sdk';
import {
  connectFreighter,
  formatFreighterError,
  normalizeFreighterNetwork,
  signTransactionWithFreighter,
  syncFreighterSession,
  type FreighterV6Like,
} from '../src/lib/freighter-adapter.js';

const TEST_ADDRESS = Keypair.random().publicKey();
const ALT_ADDRESS = Keypair.random().publicKey();
const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

function makeMockFreighter(overrides: Partial<FreighterV6Like> = {}): FreighterV6Like {
  return {
    isConnected: async () => ({ isConnected: true }),
    isAllowed: async () => ({ isAllowed: true }),
    requestAccess: async () => ({ address: TEST_ADDRESS }),
    getAddress: async () => ({ address: TEST_ADDRESS }),
    getNetwork: async () => ({ network: 'TESTNET', networkPassphrase: TESTNET_PASSPHRASE }),
    signTransaction: async (xdr) => ({ signedTxXdr: `signed:${xdr}`, signerAddress: TEST_ADDRESS }),
    ...overrides,
  };
}

test('Freighter API v6 adapter tests', async (t) => {
  await t.test('returns unavailable when Freighter extension is not connected', async () => {
    const res = await connectFreighter(
      makeMockFreighter({ isConnected: async () => ({ isConnected: false }) })
    );
    assert.deepStrictEqual(res, { status: 'unavailable' });
  });

  await t.test('connects, requests access, validates public key, and normalizes network', async () => {
    const res = await connectFreighter(
      makeMockFreighter({
        getNetwork: async () => ({
          network: 'PUBLIC',
          networkPassphrase: 'Public Global Stellar Network ; July 2015',
        }),
      })
    );
    assert.deepStrictEqual(res, {
      status: 'connected',
      address: TEST_ADDRESS,
      network: 'MAINNET',
      networkPassphrase: 'Public Global Stellar Network ; July 2015',
    });
  });

  await t.test('surfaces structured FreighterApiError when requestAccess is declined', async () => {
    await assert.rejects(
      () =>
        connectFreighter(
          makeMockFreighter({
            requestAccess: async () => ({
              address: '',
              error: { code: -4, message: 'User declined access' },
            }),
          })
        ),
      /User declined access/
    );
  });

  await t.test('unwraps signedTxXdr and forwards address + networkPassphrase on signTransaction', async () => {
    let capturedOpts: { networkPassphrase?: string; address?: string } | undefined;
    const signed = await signTransactionWithFreighter(
      'AAAA_UNSIGNED_XDR',
      { networkPassphrase: TESTNET_PASSPHRASE, address: TEST_ADDRESS },
      makeMockFreighter({
        signTransaction: async (xdr, opts) => {
          capturedOpts = opts;
          return { signedTxXdr: `v6_signed_${xdr}`, signerAddress: TEST_ADDRESS };
        },
      })
    );
    assert.strictEqual(signed, 'v6_signed_AAAA_UNSIGNED_XDR');
    assert.deepStrictEqual(capturedOpts, {
      networkPassphrase: TESTNET_PASSPHRASE,
      address: TEST_ADDRESS,
    });
  });

  await t.test('throws descriptive error when signTransaction returns error or empty signedTxXdr', async () => {
    await assert.rejects(
      () =>
        signTransactionWithFreighter(
          'AAAA_UNSIGNED_XDR',
          { networkPassphrase: TESTNET_PASSPHRASE, address: TEST_ADDRESS },
          makeMockFreighter({
            signTransaction: async () => ({
              signedTxXdr: '',
              signerAddress: '',
              error: { code: -4, message: 'User declined to sign' },
            }),
          })
        ),
      /User declined to sign/
    );
  });

  await t.test('syncFreighterSession refreshes live address and network when allowed', async () => {
    const synced = await syncFreighterSession(
      TEST_ADDRESS,
      makeMockFreighter({
        getAddress: async () => ({ address: ALT_ADDRESS }),
        getNetwork: async () => ({
          network: 'FUTURENET',
          networkPassphrase: 'Test SDF Future Network ; October 2022',
        }),
      })
    );
    assert.deepStrictEqual(synced, { address: ALT_ADDRESS, network: 'FUTURENET' });

    const notAllowed = await syncFreighterSession(
      TEST_ADDRESS,
      makeMockFreighter({ isAllowed: async () => ({ isAllowed: false }) })
    );
    assert.strictEqual(notAllowed, null);
  });

  await t.test('normalizeFreighterNetwork and formatFreighterError handle edge cases', () => {
    assert.strictEqual(normalizeFreighterNetwork('TESTNET'), 'TESTNET');
    assert.strictEqual(normalizeFreighterNetwork('PUBLIC'), 'MAINNET');
    assert.strictEqual(
      normalizeFreighterNetwork('', 'Public Global Stellar Network ; July 2015'),
      'MAINNET'
    );
    assert.strictEqual(formatFreighterError({ message: 'boom' }, 'fallback'), 'boom');
    assert.strictEqual(formatFreighterError(undefined, 'fallback'), 'fallback');
  });
});
