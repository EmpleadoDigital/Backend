import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class FileUploadDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file: any;

  @ApiPropertyOptional({ example: 'logos', default: 'media' })
  folder?: string;
}

export class UploadResponseDto {
  @ApiProperty({ example: '/uploads/tenant-1/media/uuid.png' })
  url: string;

  @ApiProperty({ example: 'tenant-1/media/uuid.png' })
  path: string;

  @ApiProperty({ example: 'uuid.png' })
  filename: string;

  @ApiProperty({ example: 'image/png' })
  mimeType: string;

  @ApiProperty({ example: 1048576 })
  sizeBytes: number;

  @ApiProperty({ example: 'local', enum: ['local', 'supabase'] })
  driver: 'local' | 'supabase';
}
