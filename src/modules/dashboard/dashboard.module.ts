import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { DashboardService } from "./dashboard.service";
import { DashboardController } from "./dashboard.controller";
import { PlanningModule } from "../planning/planning.module";
@Module({
  imports: [PrismaModule, PlanningModule],
  providers: [DashboardService],
  controllers: [DashboardController],
})
export class DashboardModule {}
