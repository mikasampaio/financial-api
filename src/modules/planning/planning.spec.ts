import { ValidationPipe } from "@nestjs/common";
import { PlanningService } from "./planning.service";
import { BudgetPeriodDto, SaveBudgetDto } from "./planning.dto";

const owner = "507f1f77bcf86cd799439011";
const other = "507f1f77bcf86cd799439012";
const category = "507f1f77bcf86cd799439013";

describe("Orçamentos e metas", () => {
  it("calcula limites total e por categoria no mês do usuário", async () => {
    const prisma = {
      budget: {
        findMany: jest.fn().mockResolvedValue([
          { id: "total", userId: owner, categoryId: null, limit: 500 },
          { id: "category", userId: owner, categoryId: category, limit: 100 },
        ]),
      },
      transaction: {
        groupBy: jest.fn().mockResolvedValue([
          { categoryId: category, _sum: { amount: 75.25 } },
          { categoryId: null, _sum: { amount: 20 } },
        ]),
      },
    };
    const result = await new PlanningService(prisma as any).listBudgets(owner, {
      year: 2026,
      month: 2,
    });
    expect(result[0]).toMatchObject({
      spent: 95.25,
      remaining: 404.75,
      percentUsed: 19.05,
    });
    expect(result[1]).toMatchObject({
      spent: 75.25,
      remaining: 24.75,
      percentUsed: 75.25,
    });
    expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: owner,
          type: "EXPENSE",
          date: {
            gte: expect.any(Date),
            lte: expect.any(Date),
          },
        }),
      }),
    );
  });

  it("usa chave distinta para orçamento total e por categoria", async () => {
    const prisma = {
      budget: { upsert: jest.fn() },
      category: { findFirst: jest.fn().mockResolvedValue({ id: category }) },
    };
    const service = new PlanningService(prisma as any);
    await service.saveBudget(owner, { year: 2026, month: 2, limit: "500" });
    await service.saveBudget(owner, {
      year: 2026,
      month: 2,
      categoryId: category,
      limit: "100",
    });
    expect(prisma.budget.upsert.mock.calls[0][0].where.key).not.toBe(
      prisma.budget.upsert.mock.calls[1][0].where.key,
    );
    expect(prisma.category.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        type: "EXPENSE",
        OR: expect.arrayContaining([{ userId: owner }]),
      }),
    });
  });

  it("impede saque maior que o saldo e atualização por outro usuário", async () => {
    const prisma = {
      financialGoal: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: "goal", saved: 10 })
          .mockResolvedValueOnce(null),
        updateMany: jest.fn(),
      },
    };
    const service = new PlanningService(prisma as any);
    await expect(
      service.contribute(owner, "goal", { amount: "11" }, "withdraw"),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.updateGoal(other, "goal", { name: "Outra" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.financialGoal.updateMany).not.toHaveBeenCalled();
  });

  it("atualiza aporte com comparação de saldo para evitar perda concorrente", async () => {
    const prisma = {
      financialGoal: {
        findFirst: jest.fn().mockResolvedValue({ id: "goal", saved: 10 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    await new PlanningService(prisma as any).contribute(
      owner,
      "goal",
      { amount: "0.25" },
      "deposit",
    );
    expect(prisma.financialGoal.updateMany).toHaveBeenCalledWith({
      where: { id: "goal", userId: owner, saved: 10 },
      data: { saved: 10.25 },
    });
  });

  it("rejeita período ausente ou limite inválido", async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    for (const value of [{ month: 2 }, { year: 2026, month: 13 }]) {
      await expect(
        pipe.transform(value, { type: "query", metatype: BudgetPeriodDto }),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      pipe.transform(
        { year: 2026, month: 2, limit: "0" },
        { type: "body", metatype: SaveBudgetDto },
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
