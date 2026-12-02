import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString } from 'class-validator';

/** Largest selection one bulk request may touch. */
export const BULK_MEDIA_MAX = 500;

export class BulkDeleteMediaDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_MEDIA_MAX)
  @IsString({ each: true })
  filenames!: string[];
}

export class BulkMoveMediaDto extends BulkDeleteMediaDto {
  /** Target folder; null (or left out) moves the files out of every folder. */
  @IsOptional()
  @IsInt()
  folderId?: number | null;
}
