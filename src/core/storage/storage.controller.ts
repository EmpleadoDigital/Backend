import 'multer';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { CurrentUser } from '../decorators/current-user.decorator.js';
import { Public } from '../decorators/public.decorator.js';
import { AppConfigService } from '../config/app-config.service.js';
import type { AuthenticatedUser } from '../../modules/auth/entities/authenticated-user.entity.js';
import { FileUploadDto, UploadResponseDto } from './dto/storage.dto.js';
import { StorageService } from './storage.service.js';

@ApiTags('Storage')
@Controller('storage')
export class StorageController {
  constructor(
    private readonly storageService: StorageService,
    private readonly appConfig: AppConfigService,
  ) {}

  @Post('upload')
  @ApiBearerAuth('access-token')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Sube una imagen (PNG, JPEG, WEBP <= 5MB) para logos, perfiles o productos',
  })
  @ApiBody({ type: FileUploadDto })
  @ApiCreatedResponse({ type: UploadResponseDto })
  async upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body('folder') folder?: string,
  ): Promise<UploadResponseDto> {
    if (!file) {
      throw new BadRequestException('Archivo no adjuntado en la peticion (campo "file")');
    }

    const tenantId = user.tenantId ?? 'system';
    return this.storageService.uploadImage(file, tenantId, folder || 'media');
  }

  @Get('signed-url')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Genera una URL firmada temporal para acceder a un archivo en bucket privado del tenant',
  })
  @ApiQuery({ name: 'path', required: true, example: 'tenant-id/logos/archivo.png' })
  @ApiOkResponse({ description: 'URL firmada generada para el archivo del tenant' })
  async getSignedUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Query('path') filePath?: string,
  ): Promise<{ url: string; path: string; expiresInSec: number }> {
    const normalizedPath = filePath?.trim().replace(/^\/+/, '');
    if (!normalizedPath) {
      throw new BadRequestException('El parametro "path" es obligatorio');
    }

    const expectedPrefix = `${user.tenantId ?? 'system'}/`;
    if (!normalizedPath.startsWith(expectedPrefix)) {
      throw new ForbiddenException(
        'No tienes permiso para firmar rutas fuera de tu negocio',
      );
    }

    const result = await this.storageService.createSignedUrl(normalizedPath);
    return {
      url: result.url,
      path: normalizedPath,
      expiresInSec: result.expiresInSec,
    };
  }

  @Public()
  @Get('files/:tenantId/:folder/:filename')
  @ApiOperation({ summary: 'Sirve una imagen almacenada localmente' })
  serveLocalFile(
    @Param('tenantId') tenantId: string,
    @Param('folder') folder: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    // Basic sanitization against directory traversal
    const safeFilename = path.basename(filename);
    const safeFolder = path.basename(folder);
    const safeTenantId = path.basename(tenantId);

    const baseDir = path.resolve(this.appConfig.storageLocalDir || './uploads');
    const filePath = path.join(baseDir, safeTenantId, safeFolder, safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'Archivo no encontrado' });
    }

    return res.sendFile(filePath);
  }
}
