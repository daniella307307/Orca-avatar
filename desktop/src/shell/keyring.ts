import { safeStorage } from 'electron';
import type { Keyring } from '../assistant/credentials';

/**
 * Chromium's keyring backends on Linux. Without a Secret Service or KWallet it falls back to
 * `basic_text`, which only obfuscates with a hard-coded password: a key stored that way is as good
 * as plain text, so ORCA refuses to store one. Ask only after `ready`.
 */
const PLAIN_BACKENDS = new Set(['basic_text', 'unknown']);

export const electronKeyring = (): Keyring => ({
  usable: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || !PLAIN_BACKENDS.has(safeStorage.getSelectedStorageBackend())),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (cipher) => safeStorage.decryptString(cipher),
});
