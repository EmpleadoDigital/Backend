import 'multer';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import { FileUploadDto } from '../../../core/storage/dto/storage.dto.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  TenantProfileResponseDto,
  UpdateTenantProfileDto,
} from '../dto/tenant.dto.js';
import { TenantService } from '../services/tenant.service.js';

@ApiTags('Tenant')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard)
@Controller('tenant')
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  @Get('profile')
  @Roles(UserRole.OWNER, UserRole.STAFF, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Obtiene el perfil del negocio con CLABE enmascarada',
  })
  @ApiOkResponse({ type: TenantProfileResponseDto })
  getProfile(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<TenantProfileResponseDto> {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return this.tenantService.getProfile(user.tenantId);
  }

  @Patch('profile')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary:
      'Actualiza perfil del negocio, valida direccion en Google Maps y cifra CLABE bancaria',
  })
  @ApiOkResponse({ type: TenantProfileResponseDto })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateTenantProfileDto,
    @Req() request: Request,
  ): Promise<TenantProfileResponseDto> {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return this.tenantService.updateProfile(
      user,
      user.tenantId,
      dto,
      request.ip,
    );
  }

  @Post('logo')
  @Roles(UserRole.OWNER)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: FileUploadDto })
  @ApiOperation({ summary: 'Sube el logotipo oficial del negocio' })
  @ApiOkResponse({ type: TenantProfileResponseDto })
  uploadLogo(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<TenantProfileResponseDto> {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    if (!file) {
      throw new BadRequestException('Archivo no adjuntado en el campo "file"');
    }
    return this.tenantService.uploadLogo(user.tenantId, file);
  }
}
