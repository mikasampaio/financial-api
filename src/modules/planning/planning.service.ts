import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { calculatePeriodDates } from "src/common/helpers/calculate-period-dates.helper";
import {
  BudgetPeriodDto,
  CreateGoalDto,
  GoalContributionDto,
  SaveBudgetDto,
  UpdateGoalDto,
} from "./planning.dto";

const money = (value: number) => Math.round(value * 100) / 100;
const progress = (saved: number, target: number) =>
  money((saved / target) * 100);

@Injectable()
export class PlanningService {
  constructor(private readonly prisma: PrismaService) {}

  async listBudgets(userId: string, { year, month }: BudgetPeriodDto) {
    const { startDate, endDate } = calculatePeriodDates(year, month);
    const [budgets, expenses] = await Promise.all([
      this.prisma.budget.findMany({
        where: { userId, year, month },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.transaction.groupBy({
        by: ["categoryId"],
        where: {
          userId,
          type: "EXPENSE",
          date: { gte: startDate, lte: endDate },
        },
        _sum: { amount: true },
      }),
    ]);
    const totalSpent = money(
      expenses.reduce((sum, row) => sum + (row._sum.amount ?? 0), 0),
    );
    return budgets.map((budget) => {
      const spent = budget.categoryId
        ? money(
            expenses.find((row) => row.categoryId === budget.categoryId)?._sum
              .amount ?? 0,
          )
        : totalSpent;
      return {
        ...budget,
        spent,
        remaining: money(budget.limit - spent),
        percentUsed: money((spent / budget.limit) * 100),
      };
    });
  }

  async saveBudget(userId: string, data: SaveBudgetDto) {
    const categoryId = data.categoryId ?? null;
    if (categoryId) {
      const category = await this.prisma.category.findFirst({
        where: {
          id: categoryId,
          type: "EXPENSE",
          OR: [{ userId }, { userId: null }, { userId: { isSet: false } }],
        },
      });
      if (!category)
        throw new BadRequestException("Categoria de despesa indisponível");
    }
    const key = `${userId}:${data.year}:${data.month}:${categoryId ?? "total"}`;
    const limit = Number(data.limit);
    return this.prisma.budget.upsert({
      where: { key },
      create: {
        key,
        userId,
        year: data.year,
        month: data.month,
        categoryId,
        limit,
      },
      update: { limit },
    });
  }

  async deleteBudget(userId: string, id: string) {
    const result = await this.prisma.budget.deleteMany({
      where: { id, userId },
    });
    if (!result.count) throw new NotFoundException("Orçamento não encontrado");
    return { message: "Orçamento excluído" };
  }

  async listGoals(userId: string) {
    const goals = await this.prisma.financialGoal.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    return goals.map((goal) => ({
      ...goal,
      remaining: money(Math.max(0, goal.target - goal.saved)),
      progressPercent: progress(goal.saved, goal.target),
      completed: goal.saved >= goal.target,
    }));
  }

  createGoal(userId: string, data: CreateGoalDto) {
    return this.prisma.financialGoal.create({
      data: {
        userId,
        name: data.name.trim(),
        target: Number(data.target),
        deadline: data.deadline ? new Date(data.deadline) : null,
      },
    });
  }

  async updateGoal(userId: string, id: string, data: UpdateGoalDto) {
    const existing = await this.prisma.financialGoal.findFirst({
      where: { id, userId },
    });
    if (!existing) throw new NotFoundException("Meta não encontrada");
    const updated = await this.prisma.financialGoal.updateMany({
      where: { id, userId },
      data: {
        ...(data.name !== undefined && { name: data.name.trim() }),
        ...(data.target !== undefined && { target: Number(data.target) }),
        ...(data.deadline !== undefined && {
          deadline: data.deadline ? new Date(data.deadline) : null,
        }),
      },
    });
    if (!updated.count) throw new NotFoundException("Meta não encontrada");
    return this.prisma.financialGoal.findFirst({ where: { id, userId } });
  }

  async contribute(
    userId: string,
    id: string,
    data: GoalContributionDto,
    direction: "deposit" | "withdraw",
  ) {
    const delta =
      Math.round(Number(data.amount) * 100) *
      (direction === "deposit" ? 1 : -1);
    const goal = await this.prisma.financialGoal.findFirst({
      where: { id, userId },
    });
    if (!goal) throw new NotFoundException("Meta não encontrada");
    const current = Math.round(goal.saved * 100);
    if (current + delta < 0)
      throw new BadRequestException("Saldo da meta insuficiente");
    const updated = await this.prisma.financialGoal.updateMany({
      where: { id, userId, saved: goal.saved },
      data: { saved: (current + delta) / 100 },
    });
    if (!updated.count)
      throw new ConflictException(
        "Meta alterada simultaneamente; tente novamente",
      );
    return this.prisma.financialGoal.findFirst({ where: { id, userId } });
  }

  async deleteGoal(userId: string, id: string) {
    const result = await this.prisma.financialGoal.deleteMany({
      where: { id, userId },
    });
    if (!result.count) throw new NotFoundException("Meta não encontrada");
    return { message: "Meta excluída" };
  }
}
