import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { TransactionService } from "./transaction.service";
import { PrismaModule } from "../prisma/prisma.module";
import { TransactionController } from "./transaction.controller";
import { LoggerMiddleware } from "src/common/middlewares/userId.middleware";
import { CategoryModule } from "../categories/category.module";
import { TransactionExtractionService } from "./transaction-extraction.service";

@Module({
  imports: [PrismaModule, CategoryModule],
  controllers: [TransactionController],
  providers: [TransactionService, TransactionExtractionService],
  exports: [TransactionService, TransactionExtractionService],
})
export class TransactionModule {} /* implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes(TransactionController);
  }
}
 */