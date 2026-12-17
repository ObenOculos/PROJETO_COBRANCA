// PDF "Extrato da Divida" (pedido 2026-12-02): para o cobrador/gestor ver ou
// mandar ao cliente, na ligacao, o principal e o valor atualizado (com multa
// e juros) de cada parcela em aberto. Os numeros vem de
// filters/extratoDivida (mesma conta da Ficha); aqui e so layout, no padrao
// visual do Termo de Acordo (utils/termoAcordo). Documento informativo:
// o valor atualizado muda a cada dia de atraso.
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { CredorAcordo } from "../types";
import { ExtratoDivida, LinhaExtrato } from "../filters/extratoDivida";
import { todayLocalStr } from "../config/visitStatus";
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
  formatCpfCnpj,
  formatDateBr,
  formatMoneyPdf,
} from "./termoAcordo";

const RED: RGB = [185, 28, 28]; // red-700
const RED_SOFT: RGB = [254, 242, 242]; // red-50
const AMBER: RGB = [180, 83, 9]; // amber-700

export interface ExtratoDividaPdfParams {
  devedor: { nome: string; documento: string };
  /** Credor resolvido pela loja principal (utils/credorAcordo). */
  empresa: CredorAcordo | null;
  extrato: ExtratoDivida;
}

export const gerarExtratoDividaPdf = async ({
  devedor,
  empresa,
  extrato,
}: ExtratoDividaPdfParams): Promise<jsPDF> => {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const hoje = todayLocalStr();
  let y = 0;

  const setColor = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const setFill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const setDraw = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);

  const sectionTitle = (text: string, cor: RGB = PRIMARY) => {
    if (y + 20 > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
    setFill(cor);
    doc.rect(marginX, y, 2.2, 4.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    setColor(cor === PRIMARY ? PRIMARY_DARK : cor);
    doc.text(text.toUpperCase(), marginX + 4.5, y + 3.8);
    y += 8;
    doc.setFont("helvetica", "normal");
    setColor(TEXT);
  };

  // ---------- Cabecalho ----------
  setFill(PRIMARY);
  doc.rect(0, 0, pageWidth, 3, "F");
  y = 12;
  const logoBottom = await desenharLogo(doc, empresa, marginX, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  setColor(MUTED);
  doc.text(`Emitido em ${formatDateBr(hoje)}`, pageWidth - marginX, y + 3, {
    align: "right",
  });

  y = Math.max(logoBottom, y + 10) + 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  setColor(PRIMARY_DARK);
  doc.text("Extrato da Dívida", pageWidth / 2, y, { align: "center" });
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9);
  setColor(MUTED);
  doc.text(`Valores atualizados até ${formatDateBr(hoje)}`, pageWidth / 2, y + 5.5, {
    align: "center",
  });
  y += 11;
  setDraw(LINE);
  doc.setLineWidth(0.3);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  // ---------- Cliente ----------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  setColor(TEXT);
  doc.text(devedor.nome, marginX, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setColor(MUTED);
  doc.text(`CPF/CNPJ: ${formatCpfCnpj(devedor.documento)}`, marginX, y + 5);
  y += 11;

  // ---------- Resumo (4 quadros) ----------
  const tv = extrato.totalVencido;
  const encargo = tv.multa + tv.juros;
  const quadros: { rotulo: string; valor: number; cor: RGB; fundo: RGB }[] = [
    { rotulo: "Vencido (principal)", valor: tv.principal, cor: RED, fundo: RED_SOFT },
    { rotulo: "Multa + juros", valor: encargo, cor: AMBER, fundo: BG_SOFT },
    { rotulo: "Vencido atualizado", valor: tv.atualizado, cor: RED, fundo: RED_SOFT },
    { rotulo: "A vencer", valor: extrato.totalAVencer, cor: MUTED, fundo: BG_SOFT },
  ];
  const gap = 3;
  const qw = (contentWidth - gap * 3) / 4;
  const qh = 16;
  quadros.forEach((q, i) => {
    const x = marginX + i * (qw + gap);
    setFill(q.fundo);
    setDraw(LINE);
    doc.roundedRect(x, y, qw, qh, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setColor(MUTED);
    doc.text(q.rotulo, x + 3, y + 5.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(i === 2 ? 12 : 11);
    setColor(q.cor);
    doc.text(formatMoneyPdf(q.valor), x + 3, y + 12);
  });
  y += qh + 8;

  const fmtDias = (d: number) => (d > 0 ? String(d) : "-");
  // 17/12 (acordo por venda): com mais de uma venda (ou acordo + vendas),
  // as linhas saem agrupadas, cada grupo com uma linha de titulo e o
  // subtotal dele; acordo primeiro, depois as vendas pela parcela mais antiga.
  const agrupar = (linhas: LinhaExtrato[]): (LinhaExtrato | string)[] => {
    const grupos = new Map<string, LinhaExtrato[]>();
    linhas.forEach((l) => {
      const g = grupos.get(l.grupo);
      if (g) g.push(l);
      else grupos.set(l.grupo, [l]);
    });
    if (grupos.size <= 1) return linhas;
    const ordem = Array.from(grupos.entries()).sort(([ga, a], [gb, b]) =>
      ga === "Acordo" ? -1 : gb === "Acordo" ? 1 : a[0].vencimento.localeCompare(b[0].vencimento),
    );
    return ordem.flatMap(([g, ls]) => [g, ...ls]);
  };
  const tabela = (linhas: LinhaExtrato[], completa: boolean) => {
    const itens = agrupar(linhas);
    const subtotal = (g: string) =>
      linhas
        .filter((l) => l.grupo === g)
        .reduce((s, l) => s + (completa ? l.atualizado : l.principal), 0);
    const nCol = completa ? 8 : 4;
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: completa
        ? [["Venda/Título", "Parc.", "Vencimento", "Dias", "Principal", "Multa", "Juros", "Atualizado"]]
        : [["Venda/Título", "Parc.", "Vencimento", "Valor"]],
      body: itens.map((l) =>
        typeof l === "string"
          ? [
              {
                content: `${l} — ${formatMoneyPdf(subtotal(l))}`,
                colSpan: nCol,
                styles: {
                  fontStyle: "bold" as const,
                  fillColor: PRIMARY_SOFT,
                  textColor: PRIMARY_DARK,
                },
              },
            ]
          : completa
          ? [
              l.origem,
              l.parcela,
              formatDateBr(l.vencimento),
              fmtDias(l.dias),
              formatMoneyPdf(l.principal),
              l.multa > 0 ? formatMoneyPdf(l.multa) : "-",
              l.juros > 0 ? formatMoneyPdf(l.juros) : "-",
              formatMoneyPdf(l.atualizado),
            ]
          : [l.origem, l.parcela, formatDateBr(l.vencimento), formatMoneyPdf(l.principal)],
      ),
      foot: completa
        ? [[
            "Total",
            "",
            "",
            "",
            formatMoneyPdf(tv.principal),
            formatMoneyPdf(tv.multa),
            formatMoneyPdf(tv.juros),
            formatMoneyPdf(tv.atualizado),
          ]]
        : [["Total", "", "", formatMoneyPdf(extrato.totalAVencer)]],
      styles: {
        fontSize: 8,
        cellPadding: 1.8,
        textColor: TEXT,
        lineColor: LINE,
        lineWidth: 0.2,
      },
      headStyles: { fillColor: PRIMARY, textColor: 255, fontStyle: "bold" },
      footStyles: { fillColor: PRIMARY_SOFT, textColor: PRIMARY_DARK, fontStyle: "bold" },
      alternateRowStyles: { fillColor: BG_SOFT },
      columnStyles: completa
        ? {
            1: { halign: "center" },
            3: { halign: "center" },
            4: { halign: "right" },
            5: { halign: "right" },
            6: { halign: "right" },
            7: { halign: "right", fontStyle: "bold" },
          }
        : { 1: { halign: "center" }, 3: { halign: "right" } },
      theme: "grid",
      // Titulo e total da coluna com o mesmo alinhamento dos valores.
      didParseCell: (data) => {
        if (data.section === "body") return;
        const col = data.column.index;
        const direita = completa ? col >= 4 : col === 3;
        const centro = col === 1 || (completa && col === 3);
        if (direita) data.cell.styles.halign = "right";
        else if (centro) data.cell.styles.halign = "center";
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 8;
  };

  // So acordo: "do acordo"; acordo + vendas fora dele: titulo generico (os
  // grupos da tabela dizem o que e de cada um).
  const soAcordo = extrato.emAcordo && !extrato.comVendasForaDoAcordo;
  if (extrato.vencidas.length > 0) {
    sectionTitle(
      soAcordo ? "Parcelas do acordo vencidas" : "Parcelas vencidas",
      RED,
    );
    tabela(extrato.vencidas, true);
  }
  if (extrato.aVencer.length > 0) {
    sectionTitle(soAcordo ? "Parcelas do acordo a vencer" : "Parcelas a vencer");
    tabela(extrato.aVencer, false);
  }
  if (extrato.vencidas.length === 0 && extrato.aVencer.length === 0) {
    doc.setFontSize(10);
    setColor(TEXT);
    doc.text("Nenhuma parcela em aberto.", marginX, y);
    y += 8;
  }

  // ---------- Observacoes ----------
  const notas = [
    "Multa e juros calculados até a data de emissão, pela regra de cobrança da loja. " +
      "O valor atualizado aumenta a cada dia de atraso.",
    extrato.emAcordo
      ? "Cliente com acordo ativo: valem as parcelas do acordo (sem multa e juros)."
      : null,
    extrato.comVendasForaDoAcordo
      ? "As vendas fora do acordo seguem com as parcelas originais, com multa e juros."
      : null,
    "Documento informativo, sem valor de quitação.",
  ].filter(Boolean) as string[];
  if (y + 14 > pageHeight - 16) {
    doc.addPage();
    y = 16;
  }
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.5);
  setColor(MUTED);
  notas.forEach((n) => {
    const linhas = doc.splitTextToSize(n, contentWidth);
    doc.text(linhas, marginX, y);
    y += linhas.length * 3.6 + 1;
  });

  // ---------- Rodape ----------
  const empresaNome =
    empresa?.empresaNome || "Focco Brasil Distribuidora de Produtos Ópticos";
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    setDraw(LINE);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    setColor(MUTED);
    doc.text(`${empresaNome} — Extrato da Dívida`, marginX, pageHeight - 8);
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: "right",
    });
  }

  return doc;
};

export const nomeArquivoExtratoDivida = (clientName: string): string =>
  `Extrato da Divida - ${clientName} - ${todayLocalStr()}.pdf`.replace(
    /[\\/:*?"<>|]/g,
    "-",
  );
