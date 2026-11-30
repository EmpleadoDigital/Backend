import 'multer';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppConfigService } from '../config/app-config.service.js';

export interface UploadedFileResult {
  url: string;
  path: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  driver: 'local' | 'supabase';
}

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const DEFAULT_MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly supabaseClient?: SupabaseClient;

  constructor(private readonly appConfig: AppConfigService) {
    if (
      this.appConfig.storageDriver === 'supabase' &&
      this.appConfig.supabaseUrl &&
      this.appConfig.supabaseServiceRoleKey
    ) {
      this.supabaseClient = createClient(
        this.appConfig.supabaseUrl,
        this.appConfig.supabaseServiceRoleKey,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
          },
        },
      );
      this.logger.log('StorageService initialized with Supabase Storage driver');
    } else {
      this.logger.log('StorageService initialized with Local disk driver');
    }
  }

  validateImageFile(file?: Express.Multer.File): void {
    if (!file || !file.buffer) {
      throw new BadRequestException('Archivo no proporcionado');
    }

    const maxSize =
      this.appConfig.storageMaxFileSizeBytes || DEFAULT_MAX_SIZE_BYTES;
    if (file.size > maxSize) {
      throw new BadRequestException(
        `El archivo excede el tamano maximo permitido de ${Math.round(maxSize / (1024 * 1024))} MB`,
      );
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      throw new BadRequestException(
        `Tipo MIME '${file.mimetype}' no permitido. Formatos aceptados: PNG, JPEG, WEBP`,
      );
    }

    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(
        `Extension '${ext}' no permitida. Formatos aceptados: .png, .jpg, .jpeg, .webp`,
      );
    }

    // Magic numbers header validation
    if (!this.matchesMagicBytes(file.buffer, file.mimetype.toLowerCase())) {
      throw new BadRequestException(
        'El contenido del archivo no coincide con su extension o tipo MIME declarado',
      );
    }
  }

  async uploadImage(
    file: Express.Multer.File,
    tenantId: string,
    folder: string = 'media',
  ): Promise<UploadedFileResult> {
    this.validateImageFile(file);

    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    const uniqueName = `${crypto.randomUUID()}${ext}`;
    const storagePath = `${tenantId}/${folder}/${uniqueName}`;

    if (this.supabaseClient) {
      return this.uploadToSupabase(file, storagePath, uniqueName);
    }

    return this.uploadToLocal(file, storagePath, uniqueName);
  }

  private async uploadToSupabase(
    file: Express.Multer.File,
    storagePath: string,
    uniqueName: string,
  ): Promise<UploadedFileResult> {
    try {
      const bucket = this.appConfig.supabaseStorageBucket || 'private-assets';
      const ttlSeconds = this.appConfig.supabaseSignedUrlTtlSec || 604800;

      const { error } = await this.supabaseClient!.storage
        .from(bucket)
        .upload(storagePath, file.buffer, {
          contentType: file.mimetype,
          upsert: true,
        });

      if (error) {
        this.logger.error(`Supabase Storage upload error: ${error.message}`);
        return this.uploadToLocal(file, storagePath, uniqueName);
      }

      const { data: signedData, error: signError } =
        await this.supabaseClient!.storage
          .from(bucket)
          .createSignedUrl(storagePath, ttlSeconds);

      if (signError || !signedData?.signedUrl) {
        this.logger.error(
          `Supabase Storage signed URL error: ${signError?.message ?? 'missing signedUrl'}`,
        );
        return this.uploadToLocal(file, storagePath, uniqueName);
      }

      return {
        url: signedData.signedUrl,
        path: storagePath,
        filename: uniqueName,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        driver: 'supabase',
      };
    } catch (error) {
      this.logger.warn(
        `Supabase storage failed, falling back to local: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return this.uploadToLocal(file, storagePath, uniqueName);
    }
  }

  async createSignedUrl(
    storagePath: string,
    expiresInSec?: number,
  ): Promise<{ url: string; expiresInSec: number }> {
    const ttl = expiresInSec ?? this.appConfig.supabaseSignedUrlTtlSec ?? 604800;

    if (!this.supabaseClient) {
      const normalized = storagePath.replace(/^\/+/, '').replace(/\\/g, '/');
      return {
        url: `/uploads/${normalized}`,
        expiresInSec: ttl,
      };
    }

    const bucket = this.appConfig.supabaseStorageBucket || 'private-assets';
    const { data, error } = await this.supabaseClient.storage
      .from(bucket)
      .createSignedUrl(storagePath, ttl);

    if (error || !data?.signedUrl) {
      throw new InternalServerErrorException(
        `No se pudo generar URL firmada en Supabase Storage: ${error?.message ?? 'unknown'}`,
      );
    }

    return {
      url: data.signedUrl,
      expiresInSec: ttl,
    };
  }

  private async uploadToLocal(
    file: Express.Multer.File,
    storagePath: string,
    uniqueName: string,
  ): Promise<UploadedFileResult> {
    try {
      const baseDir = path.resolve(this.appConfig.storageLocalDir || './uploads');
      const targetFilePath = path.join(baseDir, storagePath);
      const targetDirPath = path.dirname(targetFilePath);

      await fs.promises.mkdir(targetDirPath, { recursive: true });
      await fs.promises.writeFile(targetFilePath, file.buffer);

      const normalizedRelativePath = `/uploads/${storagePath.replace(/\\/g, '/')}`;

      return {
        url: normalizedRelativePath,
        path: storagePath,
        filename: uniqueName,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        driver: 'local',
      };
    } catch (error) {
      throw new InternalServerErrorException(
        `Error al guardar el archivo en almacenamiento local: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private matchesMagicBytes(buffer: Buffer, mime: string): boolean {
    if (buffer.length < 12) {
      return false;
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (mime === 'image/png') {
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    }

    // JPEG: FF D8 FF
    if (mime === 'image/jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }

    // WEBP: 'RIFF' at 0..3 and 'WEBP' at 8..11
    if (mime === 'image/webp') {
      const riff = buffer.toString('ascii', 0, 4);
      const webp = buffer.toString('ascii', 8, 12);
      return riff === 'RIFF' && webp === 'WEBP';
    }

    return false;
  }
}
