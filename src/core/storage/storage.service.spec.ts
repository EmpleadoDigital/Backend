import 'multer';
import { BadRequestException } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/app-config.service.js';
import { StorageService } from './storage.service.js';

const supabaseStorageMocks = vi.hoisted(() => ({
  upload: vi.fn().mockResolvedValue({ data: { path: 'ok' }, error: null }),
  createSignedUrl: vi.fn().mockResolvedValue({
    data: {
      signedUrl:
        'https://mqarmsopzvfingoowngt.supabase.co/storage/v1/object/sign/private-assets/file.png?token=abc',
    },
    error: null,
  }),
  from: vi.fn(),
}));

supabaseStorageMocks.from.mockReturnValue({
  upload: supabaseStorageMocks.upload,
  createSignedUrl: supabaseStorageMocks.createSignedUrl,
});

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn().mockReturnValue({
    storage: {
      from: supabaseStorageMocks.from,
    },
  }),
}));

describe('StorageService', () => {
  const testUploadsDir = path.resolve('./test-uploads');

  const mockAppConfig = {
    storageDriver: 'local',
    storageLocalDir: testUploadsDir,
    storageMaxFileSizeBytes: 2 * 1024 * 1024, // 2MB
  } as unknown as AppConfigService;

  const service = new StorageService(mockAppConfig);

  const validPngBuffer = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const validJpegBuffer = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);
  const fakePdfBuffer = Buffer.from('%PDF-1.4 fake pdf data content');

  beforeAll(async () => {
    await fs.promises.mkdir(testUploadsDir, { recursive: true });
  });

  afterAll(async () => {
    await fs.promises.rm(testUploadsDir, { recursive: true, force: true });
  });

  describe('validateImageFile', () => {
    it('throws BadRequestException if file is missing', () => {
      expect(() => service.validateImageFile(undefined)).toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException if file exceeds max size', () => {
      const largeFile = {
        buffer: Buffer.alloc(3 * 1024 * 1024),
        size: 3 * 1024 * 1024,
        mimetype: 'image/png',
        originalname: 'large.png',
      } as Express.Multer.File;

      expect(() => service.validateImageFile(largeFile)).toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException if MIME type is not allowed', () => {
      const pdfFile = {
        buffer: fakePdfBuffer,
        size: fakePdfBuffer.length,
        mimetype: 'application/pdf',
        originalname: 'document.pdf',
      } as Express.Multer.File;

      expect(() => service.validateImageFile(pdfFile)).toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException if extension does not match', () => {
      const exeFile = {
        buffer: validPngBuffer,
        size: validPngBuffer.length,
        mimetype: 'image/png',
        originalname: 'virus.exe',
      } as Express.Multer.File;

      expect(() => service.validateImageFile(exeFile)).toThrow(
        BadRequestException,
      );
    });

    it('throws BadRequestException if magic bytes do not match declared MIME', () => {
      const spoofedFile = {
        buffer: fakePdfBuffer,
        size: fakePdfBuffer.length,
        mimetype: 'image/png',
        originalname: 'fake.png',
      } as Express.Multer.File;

      expect(() => service.validateImageFile(spoofedFile)).toThrow(
        BadRequestException,
      );
    });

    it('passes validation for valid PNG and JPEG files', () => {
      const validPng = {
        buffer: validPngBuffer,
        size: validPngBuffer.length,
        mimetype: 'image/png',
        originalname: 'logo.png',
      } as Express.Multer.File;

      const validJpeg = {
        buffer: validJpegBuffer,
        size: validJpegBuffer.length,
        mimetype: 'image/jpeg',
        originalname: 'photo.jpg',
      } as Express.Multer.File;

      expect(() => service.validateImageFile(validPng)).not.toThrow();
      expect(() => service.validateImageFile(validJpeg)).not.toThrow();
    });
  });

  describe('uploadImage (local driver)', () => {
    it('saves file to disk and returns normalized relative URL', async () => {
      const file = {
        buffer: validPngBuffer,
        size: validPngBuffer.length,
        mimetype: 'image/png',
        originalname: 'barber-logo.png',
      } as Express.Multer.File;

      const result = await service.uploadImage(file, 'tenant-barber', 'logos');

      expect(result.driver).toBe('local');
      expect(result.url).toMatch(/^\/uploads\/tenant-barber\/logos\/[a-f0-9-]+\.png$/);
      expect(result.path).toMatch(/^tenant-barber\/logos\/[a-f0-9-]+\.png$/);
      expect(result.sizeBytes).toBe(validPngBuffer.length);

      const savedPath = path.join(testUploadsDir, result.path);
      expect(fs.existsSync(savedPath)).toBe(true);
    });
  });

  describe('uploadImage (supabase private bucket driver)', () => {
    it('uploads to private-assets bucket and returns signed URL', async () => {
      const supabaseConfig = {
        storageDriver: 'supabase',
        supabaseUrl: 'https://mqarmsopzvfingoowngt.supabase.co',
        supabaseServiceRoleKey: 'service-role-test',
        supabaseStorageBucket: 'private-assets',
        supabaseSignedUrlTtlSec: 604800,
        storageLocalDir: testUploadsDir,
        storageMaxFileSizeBytes: 2 * 1024 * 1024,
      } as unknown as AppConfigService;

      const supaService = new StorageService(supabaseConfig);
      const file = {
        buffer: validPngBuffer,
        size: validPngBuffer.length,
        mimetype: 'image/png',
        originalname: 'product.png',
      } as Express.Multer.File;

      const result = await supaService.uploadImage(file, 'tenant-1', 'products');

      expect(result.driver).toBe('supabase');
      expect(supabaseStorageMocks.from).toHaveBeenCalledWith('private-assets');
      expect(supabaseStorageMocks.upload).toHaveBeenCalledWith(
        expect.stringMatching(/^tenant-1\/products\/[a-f0-9-]+\.png$/),
        validPngBuffer,
        expect.objectContaining({ contentType: 'image/png', upsert: true }),
      );
      expect(supabaseStorageMocks.createSignedUrl).toHaveBeenCalledWith(
        result.path,
        604800,
      );
      expect(result.url).toContain('/object/sign/private-assets/');
    });
  });
});
