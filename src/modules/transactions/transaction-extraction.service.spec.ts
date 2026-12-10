import { mapCsvRows, type CsvMapping } from "./transaction-extraction.service";

const base: CsvMapping = {
  separador: ",",
  temCabecalho: true,
  colData: 0,
  colDescricao: 1,
  colValor: 2,
  formatoData: "DD/MM/YYYY",
  decimalComVirgula: false,
  despesaQuandoNegativo: true,
};

describe("mapCsvRows", () => {
  it("mapeia valor negativo como despesa e normaliza a data", () => {
    const csv = [
      "data,descricao,valor",
      "05/12/2026,Mercado,-150.00",
      "06/12/2026,Salario,3000.00",
    ].join("\n");

    expect(mapCsvRows(csv, base)).toEqual([
      { descricao: "Mercado", valor: 150, data: "2026-12-05", tipo: "EXPENSE" },
      { descricao: "Salario", valor: 3000, data: "2026-12-06", tipo: "INCOME" },
    ]);
  });

  it("entende decimal com vírgula, separador ';' e cifrão", () => {
    const csv = [
      "Data;Lançamento;Valor",
      "05/12/2026;Uber;-R$ 1.234,56",
    ].join("\n");

    expect(
      mapCsvRows(csv, {
        ...base,
        separador: ";",
        decimalComVirgula: true,
      }),
    ).toEqual([
      { descricao: "Uber", valor: 1234.56, data: "2026-12-05", tipo: "EXPENSE" },
    ]);
  });

  it("lida com extrato PicPay: valor entre aspas, decimal-vírgula e menos Unicode", () => {
    const csv = [
      'data,hora,tipo,"origem / destino",valor,"forma de pagamento"',
      '2026-12-07,17:17,"Dinheiro guardado","No cofrinho Comprar minha casa","−R$ 1.000,00","Com saldo"',
      '2026-12-07,12:52,"Rendimento recebido","Rendimento de conta","+R$ 16,22",',
    ].join("\n");

    expect(
      mapCsvRows(csv, {
        separador: ",",
        temCabecalho: true,
        colData: 0,
        colDescricao: 3,
        colValor: 4,
        formatoData: "YYYY-MM-DD",
        decimalComVirgula: true,
        despesaQuandoNegativo: true,
      }),
    ).toEqual([
      {
        descricao: "No cofrinho Comprar minha casa",
        valor: 1000,
        data: "2026-12-07",
        tipo: "EXPENSE",
      },
      {
        descricao: "Rendimento de conta",
        valor: 16.22,
        data: "2026-12-07",
        tipo: "INCOME",
      },
    ]);
  });

  it("lida com preâmbulo antes do cabeçalho, ';' e data DD/MM/YYYY (Inter)", () => {
    const csv = [
      " Extrato Conta Corrente ",
      "Conta ;373095791",
      "Período ;12/10/2025 a 12/12/2025",
      "Saldo ;0,00",
      "",
      "Data Lançamento;Histórico;Descrição;Valor;Saldo",
      "11/12/2025;Pix recebido;Beltrano de Tal;40,00;0,00",
      "05/12/2025;Pix enviado;Fulano de Tal;-57,45;-57,45",
    ].join("\n");

    // Linhas de preâmbulo e o próprio cabeçalho caem fora porque a col 0 não é data.
    expect(
      mapCsvRows(csv, {
        separador: ";",
        temCabecalho: true,
        colData: 0,
        colDescricao: 2,
        colValor: 3,
        formatoData: "DD/MM/YYYY",
        decimalComVirgula: true,
        despesaQuandoNegativo: true,
      }),
    ).toEqual([
      { descricao: "Beltrano de Tal", valor: 40, data: "2025-12-11", tipo: "INCOME" },
      { descricao: "Fulano de Tal", valor: 57.45, data: "2025-12-05", tipo: "EXPENSE" },
    ]);
  });

  it("ignora linhas inválidas (rodapé/linha vazia) e respeita temCabecalho", () => {
    const csv = [
      "10/01/2026,Pix recebido,500.00",
      "",
      "Total,,",
    ].join("\n");

    expect(mapCsvRows(csv, { ...base, temCabecalho: false })).toEqual([
      { descricao: "Pix recebido", valor: 500, data: "2026-01-10", tipo: "INCOME" },
    ]);
  });
});
