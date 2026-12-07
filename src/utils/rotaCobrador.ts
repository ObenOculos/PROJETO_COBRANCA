import { Coord, kmEntre } from "./distanciaCidades";

// Rota diaria do cobrador (07/12/2026, fase 1): ordem das cidades do dia a
// partir da cidade de saida, com km estimado. Sem endereco de cliente (muitos
// estao errados): so a sede de cada cidade (IBGE). Linha reta x FATOR_ESTRADA
// estima a estrada; o traçado real fica para a fase 2.

/** Estrada costuma ser ~30% maior que a linha reta. */
export const FATOR_ESTRADA = 1.3;
/** Velocidade media para estimar o tempo de estrada. */
export const VELOCIDADE_MEDIA_KMH = 60;

export interface ParadaRota {
  cidade: string;
  coord: Coord;
}

export interface RotaCalculada {
  ordem: ParadaRota[];
  /** km de estrada estimado de cada trecho: saida->1, 1->2, ..., ultimo->volta. */
  trechos: number[];
  totalKm: number;
  horas: number;
}

const km = (a: Coord, b: Coord) => kmEntre(a, b) * FATOR_ESTRADA;

const custo = (saida: Coord | null, ordem: ParadaRota[]) => {
  let t = 0;
  for (let i = 1; i < ordem.length; i++) t += km(ordem[i - 1].coord, ordem[i].coord);
  if (saida && ordem.length) t += km(saida, ordem[0].coord) + km(ordem[ordem.length - 1].coord, saida);
  return t;
};

/** Todas as ordens (ate 8 cidades = 40 mil, instantaneo). */
const permutacoes = <T,>(xs: T[]): T[][] => {
  if (xs.length <= 1) return [xs];
  const out: T[][] = [];
  xs.forEach((x, i) => {
    const resto = [...xs.slice(0, i), ...xs.slice(i + 1)];
    permutacoes(resto).forEach((p) => out.push([x, ...p]));
  });
  return out;
};

/** Mais de 8 cidades: vizinho mais proximo + 2-opt. */
const heuristica = (saida: Coord | null, paradas: ParadaRota[]) => {
  const resto = [...paradas];
  const ordem: ParadaRota[] = [];
  let atual = saida ?? resto[0].coord;
  while (resto.length) {
    let melhor = 0;
    resto.forEach((p, i) => {
      if (km(atual, p.coord) < km(atual, resto[melhor].coord)) melhor = i;
    });
    const [p] = resto.splice(melhor, 1);
    ordem.push(p);
    atual = p.coord;
  }
  let melhorou = true;
  while (melhorou) {
    melhorou = false;
    for (let i = 0; i < ordem.length - 1; i++)
      for (let j = i + 1; j < ordem.length; j++) {
        const nova = [...ordem.slice(0, i), ...ordem.slice(i, j + 1).reverse(), ...ordem.slice(j + 1)];
        if (custo(saida, nova) + 1e-9 < custo(saida, ordem)) {
          ordem.splice(0, ordem.length, ...nova);
          melhorou = true;
        }
      }
  }
  return ordem;
};

/** Ordem mais curta: sai da saida, passa por todas e volta. */
export const calcularRota = (saida: Coord | null, paradas: ParadaRota[]): RotaCalculada => {
  if (paradas.length === 0) return { ordem: [], trechos: [], totalKm: 0, horas: 0 };
  let ordem: ParadaRota[];
  if (paradas.length <= 8) {
    ordem = paradas;
    let melhor = Infinity;
    permutacoes(paradas).forEach((p) => {
      const c = custo(saida, p);
      if (c < melhor) {
        melhor = c;
        ordem = p;
      }
    });
  } else {
    ordem = heuristica(saida, paradas);
  }
  const trechos: number[] = [];
  if (saida) trechos.push(km(saida, ordem[0].coord));
  for (let i = 1; i < ordem.length; i++) trechos.push(km(ordem[i - 1].coord, ordem[i].coord));
  if (saida) trechos.push(km(ordem[ordem.length - 1].coord, saida));
  const totalKm = trechos.reduce((s, t) => s + t, 0);
  return { ordem, trechos, totalKm, horas: totalKm / VELOCIDADE_MEDIA_KMH };
};

/** "2h30" / "45 min". */
export const formatarHoras = (h: number) => {
  const min = Math.round(h * 60);
  if (min < 60) return `${min} min`;
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return mm ? `${hh}h${String(mm).padStart(2, "0")}` : `${hh}h`;
};
