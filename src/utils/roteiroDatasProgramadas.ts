import * as XLSX from "xlsx";
import { AllowedVisitDate } from "../types";
import { resolveAllowedConfigs } from "./visitScheduling";
import { todayLocalStr } from "../config/visitStatus";

// Roteiro do cobrador externo (Datas Programadas, 07/12/2026): sugestao
// automatica de dias por cidade, aderencia (visitas no dia programado) e
// exportacao para Excel. As regras continuam sendo DIA DO MES por cidade
// (bairro opcional) -- tabela allowed_visit_dates, sem mudanca.

/** Visita feita pelo cobrador (realizada ou nao encontrado). */
export interface VisitaFeita {
  data: string; // YYYY-MM-DD
  cidade: string | null;
  bairro: string | null;
}

export interface CidadePeso {
  cidade: string;
  /** Vencido ou clientes, conforme a base escolhida. */
  peso: number;
}

export interface ParametrosSugestao {
  /** Quantos dias do mes o cobrador trabalha na rua. */
  diasTrabalho: number;
  /** Quantas cidades no maximo no mesmo dia. */
  maxCidadesPorDia: number;
  /** Dias do mes que nao entram (ex.: sabados e domingos do mes de
   * referencia, quando ele nao trabalha no fim de semana). */
  diasFora?: number[];
  /** Quantos dias o gestor quer em cada cidade (ajuste na proposta). */
  diasPorCidade?: Record<string, number>;
}

export const SUGESTAO_PADRAO: ParametrosSugestao = {
  diasTrabalho: 22,
  maxCidadesPorDia: 3,
};

/** Dias do mes em que o cobrador trabalha: espalhados entre 1 e 28 (todo mes
 * tem esses dias; 29-31 faltam em alguns meses). */
export const diasDeTrabalho = (n: number, diasFora: number[] = []): number[] => {
  const fora = new Set(diasFora);
  const livres = Array.from({ length: 28 }, (_, i) => i + 1).filter((d) => !fora.has(d));
  if (livres.length === 0) return [1];
  const qtd = Math.max(1, Math.min(livres.length, Math.round(n)));
  if (qtd === 1) return [livres[0]];
  const dias = new Set<number>();
  for (let i = 0; i < qtd; i++)
    dias.add(livres[Math.round((i * (livres.length - 1)) / (qtd - 1))]);
  return [...dias].sort((a, b) => a - b);
};

/** Quantas vezes duas cidades foram visitadas no mesmo dia (historico). */
const visitasJuntas = (historico: VisitaFeita[]) => {
  const porData = new Map<string, Set<string>>();
  historico.forEach((v) => {
    if (!v.cidade) return;
    if (!porData.has(v.data)) porData.set(v.data, new Set());
    porData.get(v.data)!.add(v.cidade);
  });
  const pares = new Map<string, number>();
  porData.forEach((cidades) => {
    const lista = [...cidades];
    for (let i = 0; i < lista.length; i++)
      for (let j = i + 1; j < lista.length; j++) {
        const k = [lista[i], lista[j]].sort().join("|");
        pares.set(k, (pares.get(k) ?? 0) + 1);
      }
  });
  return (a: string, b: string) =>
    pares.get([a, b].sort().join("|")) ?? 0;
};

/**
 * Sugere os dias de cada cidade:
 *  - quantidade de dias proporcional ao peso (vencido ou clientes), no minimo
 *    1 e no maximo 8;
 *  - dias espalhados pelo mes (a cidade volta a cada ~N dias);
 *  - cidades que o cobrador costuma visitar no mesmo dia ficam juntas;
 *  - no maximo `maxCidadesPorDia` cidades por dia (se nao couber, o dia
 *    menos cheio por perto).
 */
export const sugerirRoteiro = (
  cidades: CidadePeso[],
  historico: VisitaFeita[],
  p: ParametrosSugestao,
): Map<string, number[]> => {
  const dias = diasDeTrabalho(p.diasTrabalho, p.diasFora);
  const n = dias.length;
  const max = Math.max(1, p.maxCidadesPorDia);
  const juntas = visitasJuntas(historico);
  const total = cidades.reduce((s, c) => s + Math.max(0, c.peso), 0);

  const qtdDias = (c: CidadePeso) => {
    const fixo = p.diasPorCidade?.[c.cidade];
    if (fixo) return Math.max(1, Math.min(n, fixo));
    if (total <= 0 || c.peso <= 0) return 1;
    return Math.max(1, Math.min(8, n, Math.round((c.peso / total) * n)));
  };

  const ordem = [...cidades].sort(
    (a, b) => qtdDias(b) - qtdDias(a) || b.peso - a.peso,
  );
  const carga = new Map<number, string[]>(dias.map((d) => [d, []]));
  const resultado = new Map<string, number[]>();

  ordem.forEach((c, rank) => {
    const k = qtdDias(c);
    const passo = n / k;
    // Cada cidade comeca num ponto diferente do mes (razao aurea), para as
    // cidades pequenas nao cairem todas no mesmo dia.
    const deslocamento = (rank * 0.618 * passo) % passo;
    const janela = Math.max(2, Math.floor(passo / 2));
    const escolhidos = new Set<number>();
    for (let j = 0; j < k; j++) {
      const alvo = Math.floor(j * passo + deslocamento) % n;
      let melhor = -1;
      let melhorNota = Infinity;
      for (let off = -janela; off <= janela; off++) {
        const i = (alvo + off + n) % n;
        const dia = dias[i];
        if (escolhidos.has(dia)) continue;
        const noDia = carga.get(dia)!;
        const afinidade = noDia.reduce((s, o) => s + juntas(c.cidade, o), 0);
        // Primeiro espalhar (dia vazio > dia com gente), depois ficar perto do
        // alvo; cidades visitadas juntas so desempatam.
        const nota =
          (noDia.length >= max ? 1000 : noDia.length * 20) +
          Math.abs(off) * 3 -
          Math.min(afinidade, 3) * 5;
        if (nota < melhorNota) {
          melhorNota = nota;
          melhor = dia;
        }
      }
      if (melhor < 0) continue;
      escolhidos.add(melhor);
      carga.get(melhor)!.push(c.cidade);
    }
    resultado.set(
      c.cidade,
      [...escolhidos].sort((a, b) => a - b),
    );
  });
  return resultado;
};

/**
 * Divide os dias de uma cidade entre os bairros (07/12/2026, pedido do
 * usuario: "cidade grande melhor segmentada entre os dias"). TODO bairro vai
 * para um dia so (bairro muito grande pode ficar com mais de um, nunca com
 * todos), equilibrando os clientes de cada dia. Bairros que o cobrador
 * costuma visitar no mesmo dia tendem a ficar juntos. Cliente sem bairro
 * continua com os dias da cidade.
 * Retorna bairro -> dias.
 */
export const dividirPorBairros = (
  diasCidade: number[],
  bairros: { bairro: string; clientes: number }[],
  historico: VisitaFeita[] = [],
  cidade = "",
): Map<string, number[]> => {
  const out = new Map<string, number[]>();
  const dias = [...diasCidade].sort((a, b) => a - b);
  const k = dias.length;
  const lista = bairros
    .filter((b) => b.bairro && b.clientes > 0)
    .sort((a, b) => b.clientes - a.clientes || a.bairro.localeCompare(b.bairro, "pt-BR"));
  if (k < 2 || lista.length < 2) return out;

  // Bairros da cidade visitados no mesmo dia (historico).
  const porData = new Map<string, Set<string>>();
  historico.forEach((v) => {
    if (v.cidade !== cidade || !v.bairro) return;
    if (!porData.has(v.data)) porData.set(v.data, new Set());
    porData.get(v.data)!.add(v.bairro.trim());
  });
  const pares = new Map<string, number>();
  porData.forEach((bs) => {
    const l = [...bs];
    for (let a = 0; a < l.length; a++)
      for (let b = a + 1; b < l.length; b++) {
        const kk = [l[a], l[b]].sort().join("|");
        pares.set(kk, (pares.get(kk) ?? 0) + 1);
      }
  });
  const juntos = (a: string, b: string) => pares.get([a, b].sort().join("|")) ?? 0;

  const total = lista.reduce((s, b) => s + b.clientes, 0);
  const media = total / k;
  const carga = dias.map(() => 0);
  const noDia: string[][] = dias.map(() => []);
  lista.forEach((b) => {
    const q = Math.max(1, Math.min(k - 1, Math.round(b.clientes / media)));
    const usados = new Set<number>();
    for (let j = 0; j < q; j++) {
      let melhor = -1;
      let melhorNota = Infinity;
      for (let i = 0; i < k; i++) {
        if (usados.has(i)) continue;
        const afinidade = noDia[i].reduce((s, o) => s + juntos(b.bairro, o), 0);
        // Equilibrar clientes primeiro; visitados juntos pesam como
        // ate meio dia de clientes.
        const nota = carga[i] - Math.min(afinidade, 3) * (media / 6) + i * 0.001;
        if (nota < melhorNota) {
          melhorNota = nota;
          melhor = i;
        }
      }
      usados.add(melhor);
      carga[melhor] += b.clientes / q;
      noDia[melhor].push(b.bairro);
    }
    out.set(b.bairro, [...usados].map((i) => dias[i]).sort((x, y) => x - y));
  });
  return out;
};

/** Visitas no dia programado: so conta visita de cidade/bairro com regra. */
export const aderencia = (
  historico: VisitaFeita[],
  regras: AllowedVisitDate[],
  collectorId: string,
) => {
  const porCidade = new Map<string, { noDia: number; total: number }>();
  let noDia = 0;
  let total = 0;
  historico.forEach((v) => {
    if (!v.cidade) return;
    const dias = resolveAllowedConfigs(
      regras,
      v.cidade,
      v.bairro,
      collectorId,
    ).map((r) => Number(r.allowed_date));
    if (dias.length === 0) return;
    const ok = dias.includes(Number(v.data.slice(8, 10)));
    const c = porCidade.get(v.cidade) ?? { noDia: 0, total: 0 };
    c.total += 1;
    if (ok) c.noDia += 1;
    porCidade.set(v.cidade, c);
    total += 1;
    if (ok) noDia += 1;
  });
  return { porCidade, geral: { noDia, total } };
};

/**
 * Excel das Datas Programadas: aba "Por cidade" (cidade + bairro com os dias
 * juntos) e "Por dia" (dia -> cidades). So dia do mes, nunca mes especifico.
 */
export const exportarDatasProgramadasExcel = (
  regras: AllowedVisitDate[],
  nomeCobrador: (id: string | null | undefined) => string,
  nomeArquivo: string,
) => {
  if (regras.length === 0) return;
  const cmp = (a: string, b: string) => a.localeCompare(b, "pt-BR");
  const porLocal = new Map<
    string,
    { cobrador: string; cidade: string; bairro: string; dias: number[] }
  >();
  const porDia = new Map<
    string,
    { cobrador: string; dia: number; locais: Set<string> }
  >();

  regras.forEach((d) => {
    const cobrador = nomeCobrador(d.collector_id);
    const dia = Number(d.allowed_date);
    const bairro = d.neighborhood || "";
    const kLocal = `${cobrador}|${d.city}|${bairro}`;
    if (!porLocal.has(kLocal))
      porLocal.set(kLocal, { cobrador, cidade: d.city, bairro, dias: [] });
    porLocal.get(kLocal)!.dias.push(dia);
    const kDia = `${cobrador}|${dia}`;
    if (!porDia.has(kDia)) porDia.set(kDia, { cobrador, dia, locais: new Set() });
    porDia.get(kDia)!.locais.add(bairro ? `${d.city} — ${bairro}` : d.city);
  });

  const linhasLocal = [...porLocal.values()]
    .sort(
      (a, b) =>
        cmp(a.cobrador, b.cobrador) ||
        cmp(a.cidade, b.cidade) ||
        cmp(a.bairro, b.bairro),
    )
    .map((r) => {
      const dias = [...new Set(r.dias)].sort((a, b) => a - b);
      return {
        Cobrador: r.cobrador,
        Cidade: r.cidade,
        Bairro: r.bairro || "(cidade inteira)",
        "Dias do mês": dias.join(", "),
        "Qtd. dias": dias.length,
      };
    });
  const linhasDia = [...porDia.values()]
    .sort((a, b) => cmp(a.cobrador, b.cobrador) || a.dia - b.dia)
    .map((r) => ({
      Cobrador: r.cobrador,
      "Dia do mês": r.dia,
      "Cidades / bairros": [...r.locais].sort(cmp).join("; "),
    }));

  const wsLocal = XLSX.utils.json_to_sheet(linhasLocal);
  wsLocal["!cols"] = [{ wch: 28 }, { wch: 24 }, { wch: 24 }, { wch: 40 }, { wch: 10 }];
  const wsDia = XLSX.utils.json_to_sheet(linhasDia);
  wsDia["!cols"] = [{ wch: 28 }, { wch: 11 }, { wch: 70 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsLocal, "Por cidade");
  XLSX.utils.book_append_sheet(wb, wsDia, "Por dia");

  const nome = nomeArquivo.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  const [ano, mes, dia] = todayLocalStr().split("-");
  XLSX.writeFile(wb, `Datas Programadas - ${nome} - ${dia}-${mes}-${ano}.xlsx`);
};
