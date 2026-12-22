import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt } from 'class-validator';

export class DeleteSubmissionsDto {
  @ApiProperty({ example: [12, 15], description: 'Ids of the submissions to delete (1–500), all from this form' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  ids: number[];
}
