import { BadRequestException } from "@nestjs/common";
import { nextOccurrence } from "../recurrences/recurrence.helper";
import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  CreateTransactionDto,
  GetParamsTransactionDto,
  GetTransactionByMonthDto,
  UpdateTransactionDto,
} from "./dtos";
import dayjs from "dayjs";
import { Transaction } from "src/generated/prisma/client";
import { months } from "src/common/utils/months.util";
import {
  buildTransactionWhereClause,
  calculateBalance,
  categoryInclude,
} from "./helpers/transaction.helpers";
import utc from "dayjs/plugin/utc";
import { CategorySuggestionService } from "../categories/category-suggestion.service";

dayjs.extend(utc);

@Injectable()
export class TransactionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categorySuggestion: CategorySuggestionService,
  ) {}

  /* Lista todas as transações */
  async get({
    page,
    limit,
    description,
    categoryId,
    type,
    startDate,
    endDate,
    userId,
  }: GetParamsTransactionDto & { userId: string }) {
    const whereParams = buildTransactionWhereClause({
      userId,
      description,
      categoryId,
      type,
      startDate,
      endDate,
    });

    return await this.prisma.transaction.findMany({
      where: whereParams,
      orderBy: {
        date: "desc",
      },
      include: categoryInclude,
      take: limit,
      skip: (page - 1) * limit,
    });
  }

  /* Obtém uma transação pelo ID */
  async getById({ id, userId }: { id: string; userId: string }) {
    return await this.prisma.transaction.findFirst({
      where: { id, userId },
      include: categoryInclude,
    });
  }

  /* Obtém todas as transações agrupadas por período */
  async getGroupedByDate({
    year,
    month,
    userId,
    search,
    categoryIds,
    type,
  }: GetTransactionByMonthDto & { userId: string }) {
    const whereParams = buildTransactionWhereClause({
      userId,
      year,
      month,
      search,
      categoryIds,
      type,
    });

    const transactions = await this.prisma.transaction.findMany({
      where: whereParams,
      orderBy: {
        date: "desc",
      },
      include: categoryInclude,
    });

    // Agrupar por data
    const grouped = transactions.reduce(
      (acc, transaction) => {
        const dateKey = dayjs(transaction.date).utc().format("YYYY-MM-DD");

        if (!acc[dateKey]) {
          acc[dateKey] = { transactions: [], total: 0 };
        }

        acc[dateKey].transactions.push(transaction);
        acc[dateKey].total += 1;
        return acc;
      },
      {} as Record<string, { transactions: Transaction[]; total: number }>,
    );

    return Object.entries(grouped).map(([date, data]) => ({
      date,
      transactions: data.transactions,
      total: data.total,
    }));
  }

  /* Obtém o saldo de transações por período */
  async getBalance({
    year,
    month,
    userId,
  }: {
    year?: number;
    month?: number;
    userId: string;
  }) {
    // Aplicar valores padrão se não fornecidos
    const yearFormat = year ?? new Date().getUTCFullYear();
    const monthFormat = month ?? new Date().getUTCMonth() + 1;

    const whereParams = buildTransactionWhereClause({
      userId,
      year: yearFormat,
      month: monthFormat,
    });

    const transactions = await this.prisma.transaction.findMany({
      where: whereParams,
    });

    return calculateBalance(transactions);
  }

  /* Obtém os meses disponíveis para um usuário */
  async getAvailableMonthsOptions(userId: string) {
    const transactions = await this.prisma.transaction.findMany({
      where: { userId },
      select: {
        date: true,
      },
    });

    const options = transactions.reduce<
      Array<{ months: { name: string; value: number }[]; year: number }>
    >((acc, transaction) => {
      const year = transaction.date.getUTCFullYear();
      const month = transaction.date.getUTCMonth() + 1;

      const monthName = months.find((m) => m.value === month)?.label;

      if (!monthName) return acc;

      const monthData = { name: monthName, value: month };

      const existingYear = acc.find((o) => o.year === year);

      if (existingYear) {
        const monthExists = existingYear.months?.find(
          (m) => m.value === monthData.value,
        );

        if (!monthExists) {
          existingYear.months.push(monthData);
        }
      } else {
        acc.push({ year, months: [monthData] });
      }
      return acc;
    }, []);

    return options
      ?.sort((a, b) => b.year - a.year)
      ?.map((o) => ({
        year: o.year,
        months: o.months.sort((a, b) => a.value - b.value),
      }));
  }

  /* Cria uma nova transação */
  async create(data: CreateTransactionDto & { userId: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: data.userId },
    });

    if (!user) {
      throw new HttpException("Usuário não encontrado", HttpStatus.NOT_FOUND);
    }

    // Sem categoria: tenta sugerir uma (do mesmo tipo) a partir da descrição.
    if (!data.categoryId && data.description) {
      const suggested = await this.categorySuggestion.suggestCategory(
        data.description,
        data.userId,
        data.type,
      );
      if (suggested) data = { ...data, categoryId: suggested.id };
    }

    if (!data.categoryId) {
      throw new BadRequestException(
        "Informe a categoria ou uma descrição que permita sugeri-la",
      );
    }

    const category = await this.prisma.category.findFirst({
      where: {
        id: data.categoryId,
        OR: [
          { userId: data.userId },
          { userId: null },
          { userId: { isSet: false } },
        ],
      },
    });

    if (data.categoryId && !category) {
      throw new HttpException("Categoria não encontrada", HttpStatus.NOT_FOUND);
    }

    if (category?.type !== data.type) {
      throw new HttpException(
        "Tipo da transação deve ser igual ao tipo da categoria",
        HttpStatus.BAD_REQUEST,
      );
    }

    const {
      frequency = "MONTHLY",
      recurrenceEndsAt,
      ...transactionData
    } = data;
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      throw new BadRequestException("Valor deve ser positivo");
    const date = new Date(data.date);
    const endsAt = recurrenceEndsAt
      ? new Date(
          recurrenceEndsAt.length === 10
            ? `${recurrenceEndsAt}T23:59:59.999Z`
            : recurrenceEndsAt,
        )
      : null;
    if (endsAt && endsAt < date)
      throw new BadRequestException(
        "Fim da recorrência deve ser igual ou posterior à data inicial",
      );
    if (!data.recurring && (data.frequency || recurrenceEndsAt))
      throw new BadRequestException(
        "Configuração de recorrência requer recurring=true",
      );
    const createData = {
      ...transactionData,
      amount,
      date,
      status: { createdAt: new Date() },
    };
    if (!data.recurring)
      return this.prisma.transaction.create({ data: createData });
    return this.prisma.$transaction(async (tx) => {
      const nextDate = nextOccurrence(date, date, frequency);
      const series = await tx.recurrence.create({
        data: {
          userId: data.userId,
          categoryId: data.categoryId!, // garantido pelo guard acima
          amount,
          description: data.description,
          type: data.type,
          startsAt: date,
          nextDate,
          frequency,
          endsAt,
          active: !endsAt || nextDate <= endsAt,
        },
      });
      return tx.transaction.create({
        data: { ...createData, recurrenceId: series.id },
      });
    });
  }

  async update(id: string, data: UpdateTransactionDto & { userId: string }) {
    const transaction = await this.getById({ id, userId: data.userId });
    if (!transaction)
      throw new HttpException("Transação não encontrada", HttpStatus.NOT_FOUND);
    const categoryId = data.categoryId ?? transaction.categoryId;
    if (categoryId) {
      const category = await this.prisma.category.findFirst({
        where: {
          id: categoryId,
          OR: [
            { userId: data.userId },
            { userId: null },
            { userId: { isSet: false } },
          ],
        },
      });
      if (!category)
        throw new HttpException(
          "Categoria não encontrada",
          HttpStatus.NOT_FOUND,
        );
      if (category.type !== (data.type ?? transaction.type)) {
        throw new HttpException(
          "Tipo da transação deve ser igual ao tipo da categoria",
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const { amount, date, userId, ...restData } = data;
    if (
      amount !== undefined &&
      (!Number.isFinite(Number(amount)) || Number(amount) <= 0)
    )
      throw new BadRequestException("Valor deve ser positivo");

    return await this.prisma.transaction.update({
      where: { id, userId },
      data: {
        ...restData,
        ...(date && { date: new Date(date) }),
        ...(amount && { amount: parseFloat(amount) }),
        status: {
          updatedAt: new Date(),
        },
      },
    });
  }

  async delete(id: string, userId: string) {
    if (!(await this.getById({ id, userId })))
      throw new HttpException("Transação não encontrada", HttpStatus.NOT_FOUND);
    await this.prisma.transaction.delete({
      where: { id, userId },
    });
  }
}
