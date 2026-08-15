import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

/**
 * Quote request payload.
 *
 * Amounts are **decimal strings**, not numbers. A JSON number is parsed as an
 * IEEE-754 double before any validator sees it, so accepting `number` here would
 * silently reintroduce the very error the Money type exists to prevent — at the
 * system boundary, on the value the customer typed.
 *
 * The pattern also rejects exponential notation (`1e6`), which is a valid JSON
 * number but not a valid monetary amount.
 */
export class QuoteRequestDto {
  @ApiProperty({
    description: 'Requested amount as a plain decimal string, e.g. "250000.00".',
    example: '250000.00',
  })
  @IsString()
  @Matches(/^\d{1,15}(\.\d{1,4})?$/, {
    message:
      'amount must be a plain decimal string with at most four decimal places, e.g. "250000.00".',
  })
  amount!: string;

  @ApiProperty({ description: 'Requested term in months.', example: 24 })
  @IsInt()
  @Min(1)
  // A term longer than fifty years is not a product this platform offers, and
  // an unbounded value would build an unbounded schedule.
  @Max(600)
  termMonths!: number;

  @ApiPropertyOptional({
    description: 'Appraised or declared collateral value, for secured products.',
    example: '1500000.00',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,15}(\.\d{1,4})?$/, {
    message: 'collateralValue must be a plain decimal string.',
  })
  collateralValue?: string;
}
