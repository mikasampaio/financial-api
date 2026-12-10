import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth } from "@nestjs/swagger";
import { TransactionService } from "./transaction.service";
import {
  CreateTransactionDto,
  UpdateTransactionDto,
  GetParamsTransactionDto,
  GetTransactionByMonthDto,
  GetBalanceQueryDto,
} from "./dtos";
import {
  CurrentUserId,
  ParamsId,
} from "src/common/decorators/params.decorator";
import { JwtAuthGuard } from "src/common/guards/jwt.guard";
import {
  ApiListTransactions,
  ApiGetBalance,
  ApiGetTransactionById,
  ApiCreateTransaction,
  ApiUpdateTransaction,
  ApiDeleteTransaction,
  ApiGetByPeriod,
  ApiGetAvailableMonthsOptions,
  ApiExtractionTransaction,
} from "./decorators/transaction-swagger.decorator";
import { TransactionExtractionService } from "./transaction-extraction.service";
import { FileInterceptor } from "@nestjs/platform-express";
import { diskStorage } from "multer";
import { extname } from "path";

@ApiTags("transactions")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("transactions")
export class TransactionController {
  constructor(
    private readonly transactionService: TransactionService,
    private readonly transactionExtrationService: TransactionExtractionService,
  ) {}

  @Get()
  @ApiListTransactions()
  get(
    @CurrentUserId() userId: string,
    @Query() query: GetParamsTransactionDto,
  ) {
    const { page = 1, limit = 10, ...filters } = query;
    return this.transactionService.get({
      page: Number(page),
      limit: Number(limit),
      ...filters,
      userId,
    });
  }

  @Get("grouped-by-date")
  getGroupedByDate(
    @CurrentUserId() userId: string,
    @Query() query: GetTransactionByMonthDto,
  ) {
    return this.transactionService.getGroupedByDate({
      ...query,
      userId,
    });
  }

  @Get("balance")
  @ApiGetBalance()
  getBalance(
    @CurrentUserId() userId: string,
    @Query() query: GetBalanceQueryDto,
  ) {
    return this.transactionService.getBalance({
      ...query,
      userId,
    });
  }

  @Get("available-months")
  @ApiGetAvailableMonthsOptions()
  getAvailableMonthsOptions(@CurrentUserId() userId: string) {
    return this.transactionService.getAvailableMonthsOptions(userId);
  }

  @Get(":id")
  @ApiGetTransactionById()
  getById(@CurrentUserId() userId: string, @ParamsId() id: string) {
    return this.transactionService.getById({ id, userId });
  }

  @Post()
  @ApiCreateTransaction()
  create(
    @CurrentUserId() userId: string,
    @Body() createTransactionDto: CreateTransactionDto,
  ) {
    return this.transactionService.create({ ...createTransactionDto, userId });
  }

  @Post("extraction")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
      fileFilter: (_req, f, cb) =>
        cb(
          null,
          f.mimetype === "application/pdf" ||
            f.mimetype.startsWith("image/") ||
            f.mimetype === "text/csv" ||
            f.mimetype === "application/vnd.ms-excel",
        ),
    }),
  )
  @ApiExtractionTransaction()
  extract(
    @CurrentUserId() userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException("Arquivo é obrigatório");

    if (file.size > 10 * 1024 * 1024) {
      throw new BadRequestException("Arquivo deve ter no máximo 10MB");
    }

    const permitido =
      file.mimetype === "application/pdf" ||
      file.mimetype.startsWith("image/") ||
      file.mimetype === "text/csv" ||
      file.mimetype === "application/vnd.ms-excel";
    if (!permitido) {
      throw new BadRequestException(
        "Arquivo deve ser PDF, imagem (PNG, JPEG, etc.) ou CSV",
      );
    }

    return this.transactionExtrationService.extractTransactionData(
      file.buffer,
      file.mimetype,
      userId,
    );
  }

  @Put(":id")
  @ApiUpdateTransaction()
  update(
    @CurrentUserId() userId: string,
    @ParamsId() id: string,
    @Body() updateTransactionDto: UpdateTransactionDto,
  ) {
    return this.transactionService.update(id, {
      ...updateTransactionDto,
      userId,
    });
  }

  @Delete(":id")
  @ApiDeleteTransaction()
  delete(@CurrentUserId() userId: string, @ParamsId() id: string) {
    return this.transactionService.delete(id, userId);
  }
}
