import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUserId } from "src/common/decorators/params.decorator";
import { JwtAuthGuard } from "src/common/guards/jwt.guard";
import { ObjectIdPipe } from "src/common/pipes/object-id.pipe";
import {
  BudgetPeriodDto,
  CreateGoalDto,
  GoalContributionDto,
  SaveBudgetDto,
  UpdateGoalDto,
} from "./planning.dto";
import { PlanningService } from "./planning.service";

@ApiTags("planning")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class PlanningController {
  constructor(private readonly service: PlanningService) {}

  @Get("budgets")
  @ApiOperation({ summary: "Consultar orçamentos e gastos de um mês" })
  budgets(@CurrentUserId() userId: string, @Query() period: BudgetPeriodDto) {
    return this.service.listBudgets(userId, period);
  }

  @Put("budgets")
  @ApiOperation({
    summary: "Criar ou atualizar limite mensal total ou por categoria",
  })
  saveBudget(@CurrentUserId() userId: string, @Body() data: SaveBudgetDto) {
    return this.service.saveBudget(userId, data);
  }

  @Delete("budgets/:id")
  deleteBudget(
    @CurrentUserId() userId: string,
    @Param("id", ObjectIdPipe) id: string,
  ) {
    return this.service.deleteBudget(userId, id);
  }

  @Get("goals")
  @ApiOperation({ summary: "Consultar metas e progresso" })
  goals(@CurrentUserId() userId: string) {
    return this.service.listGoals(userId);
  }

  @Post("goals")
  createGoal(@CurrentUserId() userId: string, @Body() data: CreateGoalDto) {
    return this.service.createGoal(userId, data);
  }

  @Patch("goals/:id")
  updateGoal(
    @CurrentUserId() userId: string,
    @Param("id", ObjectIdPipe) id: string,
    @Body() data: UpdateGoalDto,
  ) {
    return this.service.updateGoal(userId, id, data);
  }

  @Post("goals/:id/deposits")
  deposit(
    @CurrentUserId() userId: string,
    @Param("id", ObjectIdPipe) id: string,
    @Body() data: GoalContributionDto,
  ) {
    return this.service.contribute(userId, id, data, "deposit");
  }

  @Post("goals/:id/withdrawals")
  withdraw(
    @CurrentUserId() userId: string,
    @Param("id", ObjectIdPipe) id: string,
    @Body() data: GoalContributionDto,
  ) {
    return this.service.contribute(userId, id, data, "withdraw");
  }

  @Delete("goals/:id")
  deleteGoal(
    @CurrentUserId() userId: string,
    @Param("id", ObjectIdPipe) id: string,
  ) {
    return this.service.deleteGoal(userId, id);
  }
}
