import { safeStorage } from 'electron';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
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

/**
 * The e2e's keyring (`ORCA_E2E_KEYRING=ephemeral`), since the e2e runs with `--password-store=basic`
 * and so has no real one. It encrypts for real, with a key that lives only in this process's memory:
 * nothing it saved can be read after the app quits.
 */
export function ephemeralKeyring(): Keyring {
  const secret = randomBytes(32);
  return {
    usable: () => true,
    encrypt(plain) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', secret, iv);
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decrypt(sealed) {
      const decipher = createDecipheriv('aes-256-gcm', secret, sealed.subarray(0, 12));
      decipher.setAuthTag(sealed.subarray(12, 28));
      return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}
