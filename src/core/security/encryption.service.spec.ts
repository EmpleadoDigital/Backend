import { describe, expect, it } from 'vitest';
import { AppConfigService } from '../config/app-config.service.js';
import { EncryptionService } from './encryption.service.js';

describe('EncryptionService (AES-256-GCM)', () => {
  const validHexKey =
    '133f14053ab498cf611f2891455984c19384aeda90a8923e3349084ddda2d4e4';

  const createService = (key: string | undefined) => {
    const mockConfig = {
      encryptionKey: key,
    } as unknown as AppConfigService;
    return new EncryptionService(mockConfig);
  };

  it('encrypts and decrypts text correctly using AES-256-GCM', () => {
    const service = createService(validHexKey);
    const secret = 'JBSWY3DPEHPK3PXP';

    const encrypted = service.encrypt(secret);
    expect(encrypted).not.toBe(secret);
    expect(encrypted.split(':')).toHaveLength(3);

    const decrypted = service.decrypt(encrypted);
    expect(decrypted).toBe(secret);
  });

  it('produces different ciphertexts for the same plaintext due to random IV', () => {
    const service = createService(validHexKey);
    const plain = 'secret_totp_key';

    const cipher1 = service.encrypt(plain);
    const cipher2 = service.encrypt(plain);

    expect(cipher1).not.toBe(cipher2);
    expect(service.decrypt(cipher1)).toBe(plain);
    expect(service.decrypt(cipher2)).toBe(plain);
  });

  it('fails decryption if authTag or ciphertext is tampered with', () => {
    const service = createService(validHexKey);
    const plain = 'secret_data';
    const encrypted = service.encrypt(plain);
    const [iv, tag, cipher] = encrypted.split(':');

    // Tamper with ciphertext
    const tamperedCipher = cipher.slice(0, -2) + (cipher.endsWith('aa') ? 'bb' : 'aa');
    const tamperedPayload = `${iv}:${tag}:${tamperedCipher}`;

    expect(() => service.decrypt(tamperedPayload)).toThrow();
  });

  it('masks sensitive secrets showing only the requested visible characters', () => {
    const service = createService(validHexKey);
    const token = 'whsec_9876543210abcdef';

    const masked = service.mask(token, 4);
    expect(masked.endsWith('cdef')).toBe(true);
    expect(masked).toContain('••••');
    expect(masked).not.toContain('987654');

    expect(service.mask('short')).toBe('••••••••');
    expect(service.mask('')).toBe('');
  });

  it('throws InternalServerErrorException when encryption key is missing or invalid', () => {
    expect(() => createService(undefined)).toThrow();
    expect(() => createService('too_short')).toThrow();
  });
});
