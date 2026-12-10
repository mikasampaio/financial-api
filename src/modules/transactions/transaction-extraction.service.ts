import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import Papa from "papaparse";
import { CategorySuggestionService } from "../categories/category-suggestion.service";

dayjs.extend(customParseFormat);

/** Mapa que a IA devolve para um CSV de extrato (colunas 0-indexadas). */
export type CsvMapping = {
  separador: string;
  temCabecalho: boolean;
  colData: number;
  colDescricao: number;
  colValor: number;
  formatoData: string; // tokens dayjs, ex: "DD/MM/YYYY"
  decimalComVirgula: boolean; // true: "1.234,56"; false: "1234.56"
  despesaQuandoNegativo: boolean; // o sinal do valor indica despesa
};

export type LancamentoExtraido = {
  descricao: string;
  valor: number;
  data: string; // "YYYY-MM-DD"
  tipo: "INCOME" | "EXPENSE";
};

function parseValor(bruto: string, decimalComVirgula: boolean): number {
  // Bancos usam o menos Unicode (−, U+2212); normaliza para o ASCII.
  const normalizado = bruto.replace(/−/g, "-");
  const limpo = decimalComVirgula
    ? normalizado.replace(/\./g, "").replace(",", ".")
    : normalizado.replace(/,/g, "");
  return Number(limpo.replace(/[^\d.-]/g, ""));
}

/**
 * Aplica o mapa da IA a TODAS as linhas do CSV, em código (sem IA por linha).
 * Puro, para ser testável sem chamar a API.
 */
export function mapCsvRows(
  csvText: string,
  m: CsvMapping,
): LancamentoExtraido[] {
  const { data: linhas } = Papa.parse<string[]>(csvText.replace(/^﻿/, ""), {
    delimiter: m.separador,
    skipEmptyLines: true,
  });
  const dados = m.temCabecalho ? linhas.slice(1) : linhas;

  return dados.flatMap((cols) => {
    const bruto = cols[m.colValor]?.trim();
    const dataBruta = cols[m.colData]?.trim();
    if (!bruto || !dataBruta) return []; // linha vazia/rodapé

    const valor = parseValor(bruto, m.decimalComVirgula);
    const dia = dayjs(dataBruta, m.formatoData, true);
    if (!Number.isFinite(valor) || !dia.isValid()) return [];

    // shortcut: tipo só pelo sinal do valor; colunas débito/crédito separadas
    // não são suportadas.
    const ehDespesa = m.despesaQuandoNegativo ? valor < 0 : valor > 0;

    return [
      {
        descricao: cols[m.colDescricao]?.trim() ?? "",
        valor: Math.abs(valor),
        data: dia.format("YYYY-MM-DD"),
        tipo: ehDespesa ? "EXPENSE" : "INCOME",
      },
    ];
  });
}

@Injectable()
export class TransactionExtractionService {
  private readonly client: Anthropic;

  constructor(
    private readonly config: ConfigService,
    private readonly categorySuggestion: CategorySuggestionService,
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

  async extractTransactionData(data: Buffer, mimetype: string, userId: string) {
    try {
      if (!data?.length) {
        throw new BadRequestException("Arquivo não encontrado ou inválido.");
      }

      // CSV: extrato de banco pode ter centenas de linhas. A IA só detecta o
      // mapa das colunas (1 chamada barata); o código processa todas as linhas.
      if (mimetype === "text/csv" || mimetype === "application/vnd.ms-excel") {
        return await this.extractFromCsv(data.toString("utf-8"), userId);
      }

      // PDF / imagem: a IA extrai cada lançamento (poucos itens por comprovante).
      const base64 = data.toString("base64");
      const content =
        mimetype === "application/pdf"
          ? [
              {
                type: "document" as const,
                source: {
                  type: "base64" as const,
                  media_type: "application/pdf" as const,
                  data: base64,
                },
              },
            ]
          : [
              {
                type: "image" as const,
                source: {
                  type: "base64" as const,
                  media_type: mimetype as any,
                  data: base64,
                },
              },
            ];

      const output_config_zod = z.object({
        lancamentos: z.array(
          z.object({
            descricao: z.string(),
            valor: z.number(),
            data: z.string(),
            tipo: z.enum(["INCOME", "EXPENSE"]),
            outrasInformacoes: z.string().optional(),
          }),
        ),
      });

      const response = await this.client.messages.parse({
        model: "claude-haiku-5-5",
        max_tokens: 2048,
        messages: [{ role: "user", content }],
        system: `Você é um assistente que extrai dados de transações financeiras de documentos PDF ou imagens.
        Extrair os seguintes campos: descrição, valor, data, tipo e qualquer outra informação relevante.
        `,

        output_config: { format: zodOutputFormat(output_config_zod) },
      });

      const lancamentos = response.parsed_output?.lancamentos ?? [];

      const categorias = await Promise.all(
        lancamentos.map((l) =>
          this.categorySuggestion.suggestCategory(l.descricao, userId, l.tipo),
        ),
      );

      return {
        lancamentos: lancamentos.map((l, i) => ({
          ...l,
          categoria: categorias[i],
        })),
      };
    } catch (error) {
      console.error("Erro ao extrair dados da transação:", error);
      throw error;
    }
  }

  private async extractFromCsv(csvText: string, userId: string) {
    const linhas = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (linhas.length === 0) return { lancamentos: [] };

    const Mapping = z.object({
      separador: z.string(),
      temCabecalho: z.boolean(),
      colData: z.number().int(),
      colDescricao: z.number().int(),
      colValor: z.number().int(),
      formatoData: z.string(),
      decimalComVirgula: z.boolean(),
      despesaQuandoNegativo: z.boolean(),
    });

    const response = await this.client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 512,
      system: `Você analisa a AMOSTRA de um CSV de extrato bancário e devolve como interpretar as colunas.
      - Índices de coluna começam em 0.
      - formatoData usa tokens dcdo dayjs (ex: "DD/MM/YYYY", "YYYY-MM-DD").
      - decimalComVirgula: true quando o valor usa vírgula decimal ("1.234,56").
      - despesaQuandoNegativo: true quando valores negativos representam despesa.
      Não extraia lançamentos; apenas o mapa das colunas.`,
      // Só o cabeçalho + algumas linhas: barato e suficiente para o mapa.
      messages: [{ role: "user", content: linhas.slice(0, 8).join("\n") }],
      output_config: { format: zodOutputFormat(Mapping) },
    });

    if (!response.parsed_output) return { lancamentos: [] };

    const lancamentos = mapCsvRows(csvText, response.parsed_output);

    // Em CSV (volume) não sugerimos categoria por linha para não disparar N
    // chamadas à IA; o usuário define na revisão ou o create sugere ao confirmar.
    return { lancamentos: lancamentos.map((l) => ({ ...l, categoria: null })) };
  }
}
