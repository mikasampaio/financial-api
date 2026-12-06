import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import {
  IsDateString,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";

export class BudgetPeriodDto {
  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsInt()
  @Min(1970)
  @Max(9999)
  year: number;

  @ApiProperty({ example: 11 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month: number;
}

export class SaveBudgetDto extends BudgetPeriodDto {
  @ApiPropertyOptional({ description: "Omitir para orçamento mensal total" })
  @IsOptional()
  @IsMongoId()
  categoryId?: string;

  @ApiProperty({ example: "1000.00" })
  @IsString()
  @Matches(/^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  limit: string;
}

export class CreateGoalDto {
  @ApiProperty({ example: "Reserva de emergência" })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiProperty({ example: "10000.00" })
  @IsString()
  @Matches(/^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  target: string;

  @ApiPropertyOptional({ example: "2027-12-31" })
  @IsOptional()
  @IsDateString({ strict: true })
  deadline?: string;
}

export class UpdateGoalDto extends PartialType(CreateGoalDto) {}

export class GoalContributionDto {
  @ApiProperty({
    example: "250.00",
    description: "Valor positivo; use operação withdraw para retirar",
  })
  @IsString()
  @Matches(/^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  amount: string;
}
