import { Module } from "@nestjs/common";
import { CategoryService } from "./category.service";
import { CategorySuggestionService } from "./category-suggestion.service";
import { CategoryController } from "./category.controller";
import { PrismaModule } from "src/modules/prisma/prisma.module";

@Module({
  controllers: [CategoryController],
  providers: [CategoryService, CategorySuggestionService],
  imports: [PrismaModule],
  exports: [CategoryService, CategorySuggestionService],
})
export class CategoryModule {}
