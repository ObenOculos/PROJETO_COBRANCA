// PDF "Maiores devedores" (pedido do chefe, 02/12): a lista da aba Maiores
// devedores como esta na tela (filtros, ordem, Top N), para baixar e
// mandar a quem precisar. So layout -- os numeros vem prontos de MaioresDevedores; visual
// no padrao do Extrato da Divida (utils/extratoDividaPdf).
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { todayLocalStr } from "../config/visitStatus";
import { formatCpfCnpj } from "./formatters";
import {
  BG_SOFT,
  LINE,
  MUTED,
  PRIMARY,
  PRIMARY_DARK,
  PRIMARY_SOFT,
  RGB,
  TEXT,
  desenharLogo,
  formatDateBr,
  formatMoneyPdf,
} from "./termoAcordo";

const RED: RGB = [185, 28, 28]; // red-700
const RED_SOFT: RGB = [254, 242, 242]; // red-50
const AMBER: RGB = [180, 83, 9]; // amber-700

export interface LinhaDevedorPdf {
  codigo: string;
  documento: string;
  /** Nome fantasia (ClientGroup.client). */
  nome: string;
  /** Razao social, so quando difere do nome fantasia. */
  empresa: string;
  loja: string;
  cobrador: string;
  vendedor: string;
  dias: number;
  vencido: number;
  atualizado: number;
}

export interface MaioresDevedoresPdfParams {
  titulo: string;
  /** Ordem e filtros aplicados, ja em texto. */
  criterio: string;
  totalVencido: number;
  totalAtualizado: number;
  /** % do vencido da selecao que a lista representa. */
  pct: number;
  clientesSelecao: number;
  linhas: LinhaDevedorPdf[];
}

export const gerarMaioresDevedoresPdf = async (
  p: MaioresDevedoresPdfParams,
): Promise<jsPDF> => {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;
  const hoje = todayLocalStr();

  const setColor = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const setFill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const setDraw = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);

  // ---------- Cabecalho ----------
  setFill(PRIMARY);
  doc.rect(0, 0, pageWidth, 3, "F");
  let y = 10;
  const logoBottom = await desenharLogo(doc, null, marginX, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  setColor(MUTED);
  doc.text(`Emitido em ${formatDateBr(hoje)}`, pageWidth - marginX, y + 3, {
    align: "right",
  });

  y = Math.max(logoBottom, y + 10) + 9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  setColor(PRIMARY_DARK);
  doc.text(p.titulo, marginX, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setColor(MUTED);
  doc.text(p.criterio, marginX, y + 5.5);
  y += 10;

  // ---------- Resumo (3 quadros) ----------
  const quadros: { rotulo: string; valor: string; cor: RGB; fundo: RGB }[] = [
    {
      rotulo: "Vencido da lista",
      valor: formatMoneyPdf(p.totalVencido),
      cor: RED,
      fundo: RED_SOFT,
    },
    {
      rotulo: "Com multa e juros",
      valor: formatMoneyPdf(p.totalAtualizado),
      cor: AMBER,
      fundo: BG_SOFT,
    },
    {
      rotulo: `Parte do vencido de ${p.clientesSelecao} clientes`,
      valor: `${p.pct}%`,
      cor: PRIMARY_DARK,
      fundo: PRIMARY_SOFT,
    },
  ];
  const gap = 4;
  const qw = (contentWidth - gap * 2) / 3;
  const qh = 15;
  quadros.forEach((q, i) => {
    const x = marginX + i * (qw + gap);
    setFill(q.fundo);
    setDraw(LINE);
    doc.roundedRect(x, y, qw, qh, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setColor(MUTED);
    doc.text(q.rotulo, x + 3, y + 5.2);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    setColor(q.cor);
    doc.text(q.valor, x + 3, y + 11.5);
  });
  y += qh + 6;

  // ---------- Tabela ----------
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      [
        "#",
        "Cód.",
        "CPF/CNPJ",
        "Cliente (nome fantasia / empresa)",
        "Loja",
        "Cobrador",
        "Vendedor",
        "Dias",
        "Vencido",
        "Atualizado",
      ],
    ],
    body: p.linhas.map((l, i) => [
      String(i + 1),
      l.codigo || "-",
      formatCpfCnpj(l.documento),
      l.empresa ? `${l.nome}\n${l.empresa}` : l.nome,
      l.loja || "-",
      l.cobrador || "Sem cobrador",
      l.vendedor || "-",
      String(l.dias),
      formatMoneyPdf(l.vencido),
      formatMoneyPdf(l.atualizado),
    ]),
    foot: [
      [
        "",
        "",
        "",
        `Total (${p.linhas.length} clientes)`,
        "",
        "",
        "",
        "",
        formatMoneyPdf(p.totalVencido),
        formatMoneyPdf(p.totalAtualizado),
      ],
    ],
    styles: {
      fontSize: 7.5,
      cellPadding: 1.6,
      textColor: TEXT,
      lineColor: LINE,
      lineWidth: 0.2,
      valign: "middle",
    },
    headStyles: { fillColor: PRIMARY, textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: PRIMARY_SOFT, textColor: PRIMARY_DARK, fontStyle: "bold" },
    alternateRowStyles: { fillColor: BG_SOFT },
    columnStyles: {
      0: { halign: "right", cellWidth: 8, textColor: MUTED },
      1: { cellWidth: 14 },
      2: { cellWidth: 31 },
      3: { cellWidth: 66 },
      4: { cellWidth: 30 },
      5: { cellWidth: 28 },
      6: { cellWidth: 28 },
      7: { halign: "center", cellWidth: 11 },
      8: { halign: "right", fontStyle: "bold", textColor: RED },
      9: { halign: "right" },
    },
    theme: "grid",
    showFoot: "lastPage",
    didParseCell: (data) => {
      const col = data.column.index;
      if (data.section !== "body") {
        if (col >= 8) data.cell.styles.halign = "right";
        else if (col === 7) data.cell.styles.halign = "center";
        return;
      }
      // Atraso grande em vermelho (mesmo corte da tela: > 90 dias).
      if (col === 7 && p.linhas[data.row.index]?.dias > 90) {
        data.cell.styles.textColor = RED;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  // ---------- Rodape ----------
  const totalPages = doc.getNumberOfPages();
  for (let pg = 1; pg <= totalPages; pg++) {
    doc.setPage(pg);
    setDraw(LINE);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    setColor(MUTED);
    doc.text(
      "Vencido sem multa e juros; atualizado = vencido + multa e juros até a data de emissão.",
      marginX,
      pageHeight - 6,
    );
    doc.text(`Página ${pg} de ${totalPages}`, pageWidth - marginX, pageHeight - 6, {
      align: "right",
    });
  }

  return doc;
};

export const nomeArquivoMaioresDevedores = (): string =>
  `Maiores devedores - ${todayLocalStr()}.pdf`;
