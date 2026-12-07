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
  /** Clientes na carteira (regra dos 2 dias minimos). */
  clientes?: number;
}

/** Cidade ou bairro com mais clientes que isto tem 2 dias ou mais (07/12,
 * regra do gestor; o usuario escolhe 15 ou 30 na montagem automatica). */
export const OPCOES_MINIMO_2_DIAS = [15, 30] as const;
export const CLIENTES_MINIMO_2_DIAS_PADRAO = 15;
const minimoDias = (clientes: number | undefined, limite: number) =>
  (clientes ?? 0) > limite ? 2 : 1;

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
  /** Dias do mes em que a cidade ja tem visita agendada (preferidos, para
   * nao deixar agendamento fora do dia). */
  diasAgendados?: Record<string, number[]>;
  /** true = as duas cidades sao longe demais para o mesmo dia. Regra
   * rigida da montagem automatica (07/12: "e ilogico visitar Fortaleza e
   * Crateus no mesmo dia"). */
  longe?: (a: string, b: string) => boolean;
  /** Mais clientes que isto: 2 dias ou mais. */
  minClientes2Dias?: number;
  /** Tolerancia (07/12, pedido do gestor): cidade que ficaria SEM NENHUM
   * dia pelo limite de km entra num dia so, se todas as cidades daquele dia
   * estiverem ate limiteKm + toleranciaKm. Precisa de `km`. */
  km?: (a: string, b: string) => number | null;
  limiteKm?: number;
  toleranciaKm?: number;
  /** Saida: cidades encaixadas pela tolerancia (dia, cidade mais longe e km). */
  encaixadas?: Map<string, { dia: number; cidade: string; km: number }>;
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
    const minimo = Math.min(
      n,
      minimoDias(c.clientes, p.minClientes2Dias ?? CLIENTES_MINIMO_2_DIAS_PADRAO),
    );
    const fixo = p.diasPorCidade?.[c.cidade];
    if (fixo) return Math.max(minimo, Math.min(n, fixo));
    if (total <= 0 || c.peso <= 0) return minimo;
    return Math.max(minimo, Math.min(8, n, Math.round((c.peso / total) * n)));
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
    const agendados = new Set(p.diasAgendados?.[c.cidade] ?? []);
    const escolhidos = new Set<number>();
    for (let j = 0; j < k; j++) {
      const alvo = Math.floor(j * passo + deslocamento) % n;
      let melhor = -1;
      let melhorNota = Infinity;
      // Procura perto do alvo; se tudo ali estiver cheio, no mes todo.
      // Dia cheio ou com cidade longe NUNCA entra: a cidade fica com menos
      // dias.
      for (const alcance of [janela, Math.ceil(n / 2)]) {
        for (let off = -alcance; off <= alcance; off++) {
          const i = (alvo + off + n) % n;
          const dia = dias[i];
          if (escolhidos.has(dia)) continue;
          const noDia = carga.get(dia)!;
          if (noDia.length >= max) continue;
          if (p.longe && noDia.some((o) => p.longe!(c.cidade, o))) continue;
          const afinidade = noDia.reduce((s, o) => s + juntas(c.cidade, o), 0);
          // Primeiro espalhar (dia vazio > dia com gente), depois ficar perto
          // do alvo; visita ja agendada e cidades visitadas juntas desempatam.
          const nota =
            noDia.length * 20 +
            Math.abs(off) * 3 -
            Math.min(afinidade, 3) * 5 -
            (agendados.has(dia) ? 8 : 0);
          if (nota < melhorNota) {
            melhorNota = nota;
            melhor = dia;
          }
        }
        if (melhor >= 0) break;
      }
      if (melhor < 0 && escolhidos.size === 0 && p.km && p.toleranciaKm && p.limiteKm != null) {
        // Nenhum dia dentro do limite: tenta o dia em que a cidade mais longe
        // do dia fica mais perto, ate limite + tolerancia (so 1 dia).
        const teto = p.limiteKm + p.toleranciaKm;
        let melhorKm = Infinity;
        let quem = "";
        dias.forEach((dia) => {
          const noDia = carga.get(dia)!;
          if (noDia.length >= max || noDia.length === 0) return;
          let pior = 0;
          let piorCidade = "";
          for (const o of noDia) {
            const d = p.km!(c.cidade, o) ?? 0;
            if (d > pior) {
              pior = d;
              piorCidade = o;
            }
          }
          if (pior <= teto && pior < melhorKm) {
            melhorKm = pior;
            melhor = dia;
            quem = piorCidade;
          }
        });
        if (melhor >= 0) p.encaixadas?.set(c.cidade, { dia: melhor, cidade: quem, km: melhorKm });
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
  minClientes2Dias: number = CLIENTES_MINIMO_2_DIAS_PADRAO,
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
    // Bairro com mais de 30 clientes: 2 dias ou mais (com 2 dias na cidade,
    // fica com os dois).
    const q = Math.max(
      Math.min(k, minimoDias(b.clientes, minClientes2Dias)),
      Math.min(k - 1, Math.round(b.clientes / media)),
      1,
    );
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

/** Visita agendada (futura) do cobrador. */
export interface VisitaAgendada {
  data: string; // YYYY-MM-DD
  cidade: string | null;
  bairro: string | null;
  nome?: string | null;
  documento?: string | null;
  /** Valor congelado no agendamento (total_pending_value). */
  valor?: number | null;
}

export type TipoConflito =
  | "cidades_longe"
  | "agendadas_fora"
  | "bairro_fora"
  | "fim_do_mes"
  | "poucos_dias";

export interface Conflito {
  tipo: TipoConflito;
  /** Cidades envolvidas (para saber se tem a ver com o que foi alterado). */
  cidades: string[];
  texto: string;
  /** Agendadas fora: quantas passam a ficar fora com a mudanca. */
  novas?: number;
  /** Cidades longe: o dia do mes. */
  dia?: number;
}

const MESES_SEM_DIA: Record<number, string> = {
  29: "fevereiro (fora do ano bissexto)",
  30: "fevereiro",
  31: "fevereiro, abril, junho, setembro e novembro",
};

/**
 * Conflitos de um roteiro (07/12/2026). So avisa, nunca bloqueia:
 *  - cidades longe uma da outra no mesmo dia (mais que o limite em km);
 *  - visitas ja agendadas que caem fora dos dias (e quantas passam a cair
 *    fora em relacao ao que esta salvo);
 *  - bairro com dia fora dos dias da cidade;
 *  - dias 29, 30 e 31, que faltam em alguns meses.
 */
export const conflitosRoteiro = (
  regras: AllowedVisitDate[],
  salvas: AllowedVisitDate[],
  visitas: VisitaAgendada[],
  /** km entre duas cidades (null = sem coordenada). */
  km: (a: string, b: string) => number | null,
  limiteKm: number,
  collectorId: string,
  /** Clientes por linha ("cidade" ou "cidade|bairro"). */
  clientesPorLinha: Map<string, number> = new Map(),
  minClientes2Dias: number = CLIENTES_MINIMO_2_DIAS_PADRAO,
): Conflito[] => {
  const out: Conflito[] = [];

  // 1. Cidades longe no mesmo dia.
  const porDia = new Map<number, Set<string>>();
  regras.forEach((r) => {
    const d = Number(r.allowed_date);
    if (!porDia.has(d)) porDia.set(d, new Set());
    porDia.get(d)!.add(r.city);
  });
  [...porDia.entries()]
    .sort((a, b) => a[0] - b[0])
    .forEach(([d, cs]) => {
      const lista = [...cs].sort((a, b) => a.localeCompare(b, "pt-BR"));
      for (let x = 0; x < lista.length; x++)
        for (let y = x + 1; y < lista.length; y++) {
          const dist = km(lista[x], lista[y]);
          if (dist !== null && dist > limiteKm)
            out.push({
              tipo: "cidades_longe",
              cidades: [lista[x], lista[y]],
              dia: d,
              texto: `Dia ${d}: ${lista[x]} e ${lista[y]} ficam a ${Math.round(dist)} km (limite ${limiteKm} km).`,
            });
        }
    });

  // 2. Agendadas fora dos dias.
  const grupos = new Map<string, { cidade: string; bairro: string | null; total: number; novas: number }>();
  visitas.forEach((v) => {
    if (!v.cidade) return;
    const dia = Number(v.data.slice(8, 10));
    const novos = resolveAllowedConfigs(regras, v.cidade, v.bairro, collectorId).map((r) =>
      Number(r.allowed_date),
    );
    if (novos.length === 0 || novos.includes(dia)) return;
    const antigos = resolveAllowedConfigs(salvas, v.cidade, v.bairro, collectorId).map((r) =>
      Number(r.allowed_date),
    );
    const temRegraPropria = regras.some(
      (r) => r.city === v.cidade && r.neighborhood && r.neighborhood === v.bairro,
    );
    const bairro = temRegraPropria ? v.bairro : null;
    const k = `${v.cidade}|${bairro ?? ""}`;
    const g = grupos.get(k) ?? { cidade: v.cidade, bairro, total: 0, novas: 0 };
    g.total += 1;
    if (antigos.length === 0 || antigos.includes(dia)) g.novas += 1;
    grupos.set(k, g);
  });
  [...grupos.values()]
    .sort((a, b) => b.total - a.total)
    .forEach((g) => {
      const local = g.bairro ? `${g.cidade} — ${g.bairro}` : g.cidade;
      out.push({
        tipo: "agendadas_fora",
        cidades: [g.cidade],
        novas: g.novas,
        texto: `${local}: ${g.total} ${g.total === 1 ? "visita agendada cai" : "visitas agendadas caem"} fora dos dias${
          g.novas > 0 && g.novas < g.total ? ` (${g.novas} por esta mudança)` : ""
        }.`,
      });
    });

  // 3. Bairro fora dos dias da cidade.
  const diasCidade = new Map<string, Set<number>>();
  regras.forEach((r) => {
    if (r.neighborhood) return;
    if (!diasCidade.has(r.city)) diasCidade.set(r.city, new Set());
    diasCidade.get(r.city)!.add(Number(r.allowed_date));
  });
  const foraBairro = new Map<string, { cidade: string; bairro: string; dias: Set<number> }>();
  regras.forEach((r) => {
    if (!r.neighborhood) return;
    const dc = diasCidade.get(r.city);
    const d = Number(r.allowed_date);
    if (!dc || dc.size === 0 || dc.has(d)) return;
    const k = `${r.city}|${r.neighborhood}`;
    const g = foraBairro.get(k) ?? { cidade: r.city, bairro: r.neighborhood, dias: new Set() };
    g.dias.add(d);
    foraBairro.set(k, g);
  });
  foraBairro.forEach((g) => {
    const ds = [...g.dias].sort((a, b) => a - b);
    const dc = [...(diasCidade.get(g.cidade) ?? [])].sort((a, b) => a - b);
    out.push({
      tipo: "bairro_fora",
      cidades: [g.cidade],
      texto: `${g.cidade} — ${g.bairro}: dia ${ds.join(", ")} fora dos dias da cidade (${dc.join(", ")}).`,
    });
  });

  // 4. Dias 29-31.
  const fimMes = new Map<string, { cidade: string; local: string; dias: Set<number>; todos: boolean }>();
  const diasLinha = new Map<string, number[]>();
  regras.forEach((r) => {
    const k = `${r.city}|${r.neighborhood ?? ""}`;
    if (!diasLinha.has(k)) diasLinha.set(k, []);
    diasLinha.get(k)!.push(Number(r.allowed_date));
  });
  diasLinha.forEach((ds, k) => {
    const altos = ds.filter((d) => d > 28);
    if (altos.length === 0) return;
    const [cidade, bairro] = k.split("|");
    fimMes.set(k, {
      cidade,
      local: bairro ? `${cidade} — ${bairro}` : cidade,
      dias: new Set(altos),
      todos: altos.length === ds.length,
    });
  });
  fimMes.forEach((g) => {
    const ds = [...g.dias].sort((a, b) => a - b);
    const maior = ds[0];
    out.push({
      tipo: "fim_do_mes",
      cidades: [g.cidade],
      texto: g.todos
        ? `${g.local}: só ${ds.length === 1 ? "o dia" : "os dias"} ${ds.join(", ")} — fica sem visita em ${MESES_SEM_DIA[maior]}.`
        : `${g.local}: ${ds.length === 1 ? "o dia" : "os dias"} ${ds.join(", ")} faltam em ${MESES_SEM_DIA[maior]}.`,
    });
  });

  // 5. Mais clientes que o limite (15 ou 30) com 1 dia so.
  const diasDe = new Map<string, Set<number>>();
  regras.forEach((r) => {
    const k = r.neighborhood ? `${r.city}|${r.neighborhood}` : r.city;
    if (!diasDe.has(k)) diasDe.set(k, new Set());
    diasDe.get(k)!.add(Number(r.allowed_date));
  });
  clientesPorLinha.forEach((qtd, linha) => {
    if (qtd <= minClientes2Dias) return;
    const [cidade, bairro] = linha.split("|");
    // Bairro sem dia proprio segue a cidade (avisado na linha da cidade).
    const dias = diasDe.get(linha);
    if (bairro && !dias) return;
    const n = dias?.size ?? 0;
    if (n !== 1) return; // sem dia nenhum ja aparece como "sem dia"
    out.push({
      tipo: "poucos_dias",
      cidades: [cidade],
      texto: `${bairro ? `${cidade} — ${bairro}` : cidade}: ${qtd} clientes com 1 dia só — acima de ${minClientes2Dias} clientes, 2 dias ou mais.`,
    });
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
