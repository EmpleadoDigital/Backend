import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import { FileUploadDto } from '../../../core/storage/dto/storage.dto.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { CheckQuota } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreateProductDto,
  PaginatedProductsResponseDto,
  ProductQueryDto,
  ProductResponseDto,
  UpdateProductDto,
} from '../dto/products.dto.js';
import { ProductsService } from '../services/products.service.js';

@ApiTags('Products')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista productos del inventario con busqueda y filtros',
  })
  @ApiOkResponse({ type: PaginatedProductsResponseDto })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ProductQueryDto,
  ): Promise<PaginatedProductsResponseDto> {
    return this.productsService.list(this.requireTenantId(user), query);
  }

  @Get('low-stock')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista productos activos con stock menor o igual al stock minimo',
  })
  @ApiOkResponse({ type: [ProductResponseDto] })
  listLowStock(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductResponseDto[]> {
    return this.productsService.listLowStock(this.requireTenantId(user));
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de un producto' })
  @ApiOkResponse({ type: ProductResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ProductResponseDto> {
    return this.productsService.getById(this.requireTenantId(user), id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @CheckQuota('products')
  @ApiOperation({
    summary: 'Crea un producto validando unicidad de SKU y cuota del plan',
  })
  @ApiCreatedResponse({ type: ProductResponseDto })
  @ApiConflictResponse({ description: 'SKU ya registrado en el negocio' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProductDto,
  ): Promise<ProductResponseDto> {
    return this.productsService.create(this.requireTenantId(user), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Actualiza un producto del inventario' })
  @ApiOkResponse({ type: ProductResponseDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductResponseDto> {
    return this.productsService.update(this.requireTenantId(user), id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Desactiva logicamente un producto del catalogo' })
  @ApiOkResponse({ type: ProductResponseDto })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ProductResponseDto> {
    return this.productsService.deactivate(this.requireTenantId(user), id);
  }

  @Post(':id/image')
  @Roles(UserRole.OWNER)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: FileUploadDto })
  @ApiOperation({ summary: 'Sube o reemplaza la imagen del producto' })
  @ApiOkResponse({ type: ProductResponseDto })
  uploadImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProductResponseDto> {
    if (!file) {
      throw new BadRequestException('Archivo no adjuntado en el campo "file"');
    }
    return this.productsService.uploadImage(
      this.requireTenantId(user),
      id,
      file,
    );
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException(
        'La cuenta no tiene un negocio (tenant) asignado',
      );
    }
    return user.tenantId;
  }
}
