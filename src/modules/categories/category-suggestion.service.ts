import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CategoryService } from "./category.service";
import { GetParamsCategoryDto } from "./dtos";
import { Category } from "src/generated/prisma/client";

const FALLBACK = "Outros";

/**
 * Decide a categoria final a partir da resposta crua da IA.
 * Mantida pura (sem rede) para ser testável sem chamar a API.
 */
export function resolveSuggestion(
  raw: { categoria?: unknown; confianca?: unknown } | null,
  validNames: string[],
  minConfidence = 0.6,
): string {
  if (!raw || typeof raw.categoria !== "string") return FALLBACK;

  if (typeof raw.confianca !== "number" || raw.confianca < minConfidence)
    return FALLBACK;

  const match = validNames.find(
    (n) => n.toLowerCase() === (raw.categoria as string).toLowerCase(),
  );
  
  return match ?? FALLBACK;
}

@Injectable()
export class CategorySuggestionService {
  private readonly client: Anthropic;

  constructor(
    private readonly config: ConfigService,
    private readonly categoryService: CategoryService,
  ) {
    // Chave de org exige o workspace no header; chave scoped não precisa dele.
    const workspaceId = this.config.get<string>("ANTHROPIC_WORKSPACE_ID");
    this.client = new Anthropic({
      apiKey: this.config.get<string>("ANTHROPIC_API_KEY"),
      ...(workspaceId && {
        defaultHeaders: { "anthropic-workspace-id": workspaceId },
      }),
    });
  }

  async suggestCategory(
    description: string,
    userId: string,
    type?: "INCOME" | "EXPENSE",
  ): Promise<Category | null> {
    const categories = await this.categoryService.get(
      { type } as GetParamsCategoryDto,
      userId,
    );

    const names = categories.map((c) => c.name);

    if (names.length === 0) return null;

    const Suggestion = z.object({
      categoria: z.enum(names as [string, ...string[]]),
      confianca: z.number().min(0).max(1),
    });

    let name: string;
    try {
      const res = await this.client.messages.parse({
        model: "claude-haiku-5-5",
        max_tokens: 512,
        system:
          `Você classifica um lançamento financeiro em UMA das categorias existentes. ` +
          `Escolha a que melhor descreve o lançamento e atribua uma confiança de 0 a 1. ` +
          `Se nenhuma servir bem, escolha a mais próxima com confiança baixa.`,
        messages: [{ role: "user", content: description }],
        output_config: { format: zodOutputFormat(Suggestion) },
      });
      
      name = resolveSuggestion(res.parsed_output, names);
    } catch {
      return null;
    }

    return categories.find((c) => c.name === name) ?? null;
  }
}
