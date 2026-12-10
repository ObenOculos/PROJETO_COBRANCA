import { strToU8, zipSync } from "fflate";

// Gravador de .xlsx com estilo (10/12/2026). O `xlsx` da SheetJS que o projeto
// usa grava valores, mas nao cor, negrito, borda nem linha congelada (so na
// versao paga). Aqui sai o minimo do formato para relatorios: textos, numeros
// e datas de verdade (da para somar, ordenar e filtrar no Excel).

/** Estilos disponiveis; a posicao na lista e o indice em styles.xml. O
 * primeiro vale para toda celula vazia da planilha: fica sem borda. */
const ESTILOS = [
  "padrao",
  "texto",
  "textoForte",
  "apagado",
  "titulo",
  "subtitulo",
  "secao",
  "cabecalho",
  "cabecalhoDireita",
  "cabecalhoMeio",
  "moeda",
  "moedaForte",
  "moedaVencido",
  "inteiro",
  "percentual",
  "data",
  "quitado",
  "emAtraso",
  "emDia",
  "cartaoRotulo",
  "cartaoMoeda",
  "cartaoInteiro",
  "total",
  "totalMoeda",
  "totalInteiro",
] as const;
export type EstiloCelula = (typeof ESTILOS)[number];

/** null = celula vazia (com a borda do estilo). Data: "YYYY-MM-DD" + "data". */
export interface Celula {
  v: string | number | null;
  e: EstiloCelula;
}

export interface AbaPlanilha {
  nome: string;
  larguras: number[];
  linhas: Celula[][];
  /** Linha do cabecalho da tabela (1 = primeira): congela e liga o filtro. */
  cabecalho?: number;
  /** Ultima linha de dados da tabela (o total fica fora do filtro). */
  fimTabela?: number;
}

const xml = (t: string) =>
  t
    // Caracteres de controle quebram o arquivo inteiro no Excel.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const coluna = (i: number): string =>
  i < 26
    ? String.fromCharCode(65 + i)
    : coluna(Math.floor(i / 26) - 1) + coluna(i % 26);

/** "YYYY-MM-DD" -> numero de serie do Excel (sem fuso). */
const serialData = (d: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569 : null;
};

const CABECALHO_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PACOTE = "http://schemas.openxmlformats.org/package/2006";
const TIPO_PLANILHA =
  "application/vnd.openxmlformats-officedocument.spreadsheetml";

// Indices: fonte | preenchimento | borda | formato | alinhamento.
const ESQ = 'horizontal="left" vertical="center" indent="1"';
const DIR = 'horizontal="right" vertical="center" indent="1"';
const MEIO = 'horizontal="center" vertical="center"';
const XF: Record<EstiloCelula, [number, number, number, number, string]> = {
  padrao: [0, 0, 0, 0, 'vertical="center"'],
  texto: [0, 0, 1, 0, ESQ],
  textoForte: [5, 0, 1, 0, ESQ],
  apagado: [2, 0, 1, 0, ESQ],
  titulo: [1, 0, 0, 0, ESQ],
  subtitulo: [2, 0, 0, 0, ESQ],
  secao: [3, 0, 0, 0, ESQ],
  cabecalho: [4, 2, 0, 0, ESQ],
  cabecalhoDireita: [4, 2, 0, 0, DIR],
  cabecalhoMeio: [4, 2, 0, 0, MEIO],
  moeda: [0, 0, 1, 164, DIR],
  moedaForte: [5, 0, 1, 164, DIR],
  moedaVencido: [6, 0, 1, 164, DIR],
  inteiro: [0, 0, 1, 3, MEIO],
  percentual: [2, 0, 1, 165, DIR],
  data: [0, 0, 1, 166, MEIO],
  quitado: [7, 4, 1, 0, MEIO],
  emAtraso: [6, 5, 1, 0, MEIO],
  emDia: [2, 0, 1, 0, MEIO],
  cartaoRotulo: [2, 3, 0, 0, ESQ],
  cartaoMoeda: [8, 3, 0, 164, ESQ],
  cartaoInteiro: [8, 3, 0, 3, ESQ],
  total: [5, 3, 2, 0, ESQ],
  totalMoeda: [5, 3, 2, 164, DIR],
  totalInteiro: [5, 3, 2, 3, MEIO],
};

const estilosXml = (): string => {
  const fonte = (tam: number, cor: string, negrito = false) =>
    `<font>${negrito ? "<b/>" : ""}<sz val="${tam}"/><color rgb="FF${cor}"/><name val="Calibri"/><family val="2"/></font>`;
  const fundo = (cor: string) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${cor}"/><bgColor indexed="64"/></patternFill></fill>`;
  const lado = (nome: string, tipo: string, cor: string) =>
    `<${nome} style="${tipo}"><color rgb="FF${cor}"/></${nome}>`;
  const fontes = [
    fonte(10, "1F2937"),
    fonte(18, "0F172A", true),
    fonte(10, "64748B"),
    fonte(12, "0F172A", true),
    fonte(10, "FFFFFF", true),
    fonte(10, "0F172A", true),
    fonte(10, "B91C1C", true),
    fonte(10, "15803D", true),
    fonte(16, "0F172A", true),
  ];
  // Os dois primeiros sao reservados pelo Excel.
  const fundos = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    fundo("1E3A5F"),
    fundo("F1F5F9"),
    fundo("F0FDF4"),
    fundo("FEF2F2"),
  ];
  const bordas = [
    "<border><left/><right/><top/><bottom/><diagonal/></border>",
    `<border><left/><right/><top/>${lado("bottom", "thin", "E2E8F0")}<diagonal/></border>`,
    `<border><left/><right/>${lado("top", "medium", "1E3A5F")}<bottom/><diagonal/></border>`,
  ];
  const xfs = ESTILOS.map((nome) => {
    const [f, p, b, n, al] = XF[nome];
    return `<xf numFmtId="${n}" fontId="${f}" fillId="${p}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${al}/></xf>`;
  });
  return (
    `${CABECALHO_XML}<styleSheet xmlns="${NS}">` +
    '<numFmts count="3">' +
    `<numFmt numFmtId="164" formatCode="${xml('"R$" #,##0.00;-"R$" #,##0.00;"–"')}"/>` +
    '<numFmt numFmtId="165" formatCode="0.0%"/>' +
    '<numFmt numFmtId="166" formatCode="dd/mm/yyyy"/>' +
    "</numFmts>" +
    `<fonts count="${fontes.length}">${fontes.join("")}</fonts>` +
    `<fills count="${fundos.length}">${fundos.join("")}</fills>` +
    `<borders count="${bordas.length}">${bordas.join("")}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>"
  );
};

/** Altura da linha pelo estilo da primeira celula (as demais, 21). */
const ALTURA: Partial<Record<EstiloCelula, number>> = {
  titulo: 34,
  secao: 28,
  cartaoRotulo: 24,
  cartaoMoeda: 34,
  total: 26,
};

const celulaXml = (c: Celula, ref: string): string => {
  const s = ESTILOS.indexOf(c.e);
  if (c.v === null || c.v === "") return `<c r="${ref}" s="${s}"/>`;
  const numero =
    typeof c.v === "number"
      ? c.v
      : c.e === "data"
        ? serialData(c.v)
        : null;
  if (numero !== null && Number.isFinite(numero))
    return `<c r="${ref}" s="${s}"><v>${numero}</v></c>`;
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(String(c.v))}</t></is></c>`;
};

/** Area da tabela, para o filtro ("A4:H120"). */
const areaTabela = (aba: AbaPlanilha): string | null =>
  aba.cabecalho && aba.fimTabela && aba.fimTabela > aba.cabecalho
    ? `A${aba.cabecalho}:${coluna(aba.larguras.length - 1)}${aba.fimTabela}`
    : null;

const abaXml = (aba: AbaPlanilha, primeira: boolean): string => {
  const area = areaTabela(aba);
  const congelar = aba.cabecalho
    ? `<pane ySplit="${aba.cabecalho}" topLeftCell="A${aba.cabecalho + 1}" activePane="bottomLeft" state="frozen"/>`
    : "";
  const linhas = aba.linhas
    .map((linha, i) => {
      const n = i + 1;
      const altura =
        ALTURA[linha[0]?.e] ?? (n === aba.cabecalho ? 28 : 21);
      const celulas = linha.map((c, j) => celulaXml(c, `${coluna(j)}${n}`));
      return `<row r="${n}" ht="${altura}" customHeight="1">${celulas.join("")}</row>`;
    })
    .join("");
  const colunas = aba.larguras.map(
    (w, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
  );
  return (
    `${CABECALHO_XML}<worksheet xmlns="${NS}">` +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<sheetViews><sheetView showGridLines="0"${primeira ? ' tabSelected="1"' : ""} workbookViewId="0">${congelar}</sheetView></sheetViews>` +
    `<cols>${colunas.join("")}</cols>` +
    `<sheetData>${linhas}</sheetData>` +
    (area ? `<autoFilter ref="${area}"/>` : "") +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    // CPF e numero da venda sao texto de proposito: sem o triangulo verde.
    `<ignoredErrors><ignoredError sqref="A1:${coluna(aba.larguras.length - 1)}${aba.linhas.length}" numberStoredAsText="1"/></ignoredErrors>` +
    "</worksheet>"
  );
};

/** Filtro e "repetir cabecalho na impressao" de cada aba. */
const nomesDefinidos = (abas: AbaPlanilha[]): string => {
  const nomes = abas.flatMap((a, i) => {
    const aba = xml(`'${a.nome.replace(/'/g, "''")}'`);
    const area = areaTabela(a);
    const ultima = coluna(a.larguras.length - 1);
    return [
      area
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${aba}!$A$${a.cabecalho}:$${ultima}$${a.fimTabela}</definedName>`
        : "",
      a.cabecalho
        ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${aba}!$${a.cabecalho}:$${a.cabecalho}</definedName>`
        : "",
    ];
  });
  const texto = nomes.join("");
  return texto ? `<definedNames>${texto}</definedNames>` : "";
};

export const gerarXlsx = (abas: AbaPlanilha[]): Uint8Array => {
  const relacao = (id: number, tipo: string, alvo: string) =>
    `<Relationship Id="rId${id}" Type="${NS_REL}/${tipo}" Target="${alvo}"/>`;
  const relacoes = (itens: string[]) =>
    `${CABECALHO_XML}<Relationships xmlns="${NS_PACOTE}/relationships">${itens.join("")}</Relationships>`;
  const parte = (nome: string, tipo: string) =>
    `<Override PartName="/xl/${nome}.xml" ContentType="${TIPO_PLANILHA}.${tipo}+xml"/>`;

  const arquivos: Record<string, string> = {
    "[Content_Types].xml":
      `${CABECALHO_XML}<Types xmlns="${NS_PACOTE}/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      parte("workbook", "sheet.main") +
      parte("styles", "styles") +
      abas.map((_, i) => parte(`worksheets/sheet${i + 1}`, "worksheet")).join("") +
      "</Types>",
    "_rels/.rels": relacoes([relacao(1, "officeDocument", "xl/workbook.xml")]),
    "xl/workbook.xml":
      `${CABECALHO_XML}<workbook xmlns="${NS}" xmlns:r="${NS_REL}"><sheets>` +
      abas
        .map(
          (a, i) =>
            `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
        )
        .join("") +
      `</sheets>${nomesDefinidos(abas)}</workbook>`,
    "xl/_rels/workbook.xml.rels": relacoes([
      ...abas.map((_, i) =>
        relacao(i + 1, "worksheet", `worksheets/sheet${i + 1}.xml`),
      ),
      relacao(abas.length + 1, "styles", "styles.xml"),
    ]),
    "xl/styles.xml": estilosXml(),
  };
  abas.forEach((a, i) => {
    arquivos[`xl/worksheets/sheet${i + 1}.xml`] = abaXml(a, i === 0);
  });
  return zipSync(
    Object.fromEntries(
      Object.entries(arquivos).map(([nome, texto]) => [nome, strToU8(texto)]),
    ),
  );
};
