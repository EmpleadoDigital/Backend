import { Injectable, InternalServerErrorException } from '@nestjs/common';
import crypto from 'node:crypto';
import { AppConfigService } from '../config/app-config.service.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12; // 96-bit nonce standard for GCM

@Injectable()
export class EncryptionService {
  private readonly keyBuffer: Buffer;

  constructor(private readonly appConfig: AppConfigService) {
    const hexKey = this.appConfig.encryptionKey;
    if (!hexKey || hexKey.length !== 64) {
      throw new InternalServerErrorException(
        'ENCRYPTION_KEY must be a 64-character hex string (32 bytes)',
      );
    }
    this.keyBuffer = Buffer.from(hexKey, 'hex');
  }

  encrypt(plainText: string): string {
    try {
      const iv = crypto.randomBytes(IV_LENGTH_BYTES);
      const cipher = crypto.createCipheriv(ALGORITHM, this.keyBuffer, iv);
      let ciphertext = cipher.update(plainText, 'utf8', 'hex');
      ciphertext += cipher.final('hex');
      const authTag = cipher.getAuthTag();
      return `${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext}`;
    } catch (error) {
      throw new InternalServerErrorException('Error encrypting sensitive data', {
        cause: error,
      });
    }
  }

  decrypt(encryptedPayload: string): string {
    try {
      const parts = encryptedPayload.split(':');
      if (parts.length !== 3) {
        throw new Error('Invalid encrypted payload format');
      }
      const [ivHex, authTagHex, ciphertextHex] = parts;
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');
      const decipher = crypto.createDecipheriv(ALGORITHM, this.keyBuffer, iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      throw new InternalServerErrorException('Error decrypting sensitive data', {
        cause: error,
      });
    }
  }

  mask(secret: string, visibleSuffix = 4, visiblePrefix = 0): string {
    if (!secret || secret.trim() === '') {
      return '';
    }
    const clean = secret.trim();
    if (clean.length <= visibleSuffix + visiblePrefix + 2) {
      return '••••••••';
    }
    const prefix = visiblePrefix > 0 ? clean.slice(0, visiblePrefix) : '';
    const suffix = visibleSuffix > 0 ? clean.slice(-visibleSuffix) : '';
    const maskedLength = Math.max(clean.length - visiblePrefix - visibleSuffix, 6);
    return `${prefix}${'•'.repeat(maskedLength)}${suffix}`;
  }
}
