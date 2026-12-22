// Feriados nacionais (22/12), para alinhar dias uteis de meses diferentes na
// comparacao do recebido. Datas YYYY-MM-DD; contas em UTC sobre a string (ver
// CLAUDE.md). A meta do mes (filters/ritmoMeta) continua so de segunda a
// sexta -- decisao do usuario de 03/12, nao muda aqui.

import { addDiasStr } from "../filters/periodo";

const FIXOS = new Set([
  "01-01",
  "04-21",
  "05-01",
  "09-07",
  "10-12",
  "11-02",
  "11-15",
  "11-20",
  "12-25",
]);

/** Domingo de Pascoa (algoritmo de Meeus). */
const pascoa = (ano: number): string => {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
};

/** Carnaval (seg e ter), Sexta-feira Santa e Corpus Christi. */
const MOVEIS = [-48, -47, -2, 60];

export const ehFeriado = (dia: string): boolean => {
  if (FIXOS.has(dia.slice(5))) return true;
  const p = pascoa(Number(dia.slice(0, 4)));
  return MOVEIS.some((n) => addDiasStr(p, n) === dia);
};
