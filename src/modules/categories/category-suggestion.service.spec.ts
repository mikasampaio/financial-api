import { resolveSuggestion } from "./category-suggestion.service";

describe("resolveSuggestion", () => {
  const names = ["Transporte", "Alimentação", "Lazer"];

  it("retorna a categoria quando é válida e a confiança é alta", () => {
    expect(
      resolveSuggestion({ categoria: "Transporte", confianca: 0.9 }, names),
    ).toBe("Transporte");
  });

  it("faz match ignorando diferença de maiúsculas/minúsculas", () => {
    expect(
      resolveSuggestion({ categoria: "transporte", confianca: 0.9 }, names),
    ).toBe("Transporte");
  });

  it("cai em 'Outros' quando a confiança é baixa", () => {
    expect(
      resolveSuggestion({ categoria: "Transporte", confianca: 0.3 }, names),
    ).toBe("Outros");
  });

  it("cai em 'Outros' quando a categoria não existe na lista", () => {
    expect(
      resolveSuggestion({ categoria: "Viagem", confianca: 0.99 }, names),
    ).toBe("Outros");
  });

  it("cai em 'Outros' quando a resposta é nula ou malformada", () => {
    expect(resolveSuggestion(null, names)).toBe("Outros");
    expect(resolveSuggestion({ confianca: 0.9 }, names)).toBe("Outros");
  });
});
