// Visitas do dia por local (10/12/2026): ordem Cidade > Bairro > Endereco e
// contagem de clientes por cidade, para o cobrador externo montar o roteiro.
import { ScheduledVisit } from "../types";
import { chaveMunicipio } from "./distanciaCidades";

export interface LocalVisita {
  cidade: string;
  bairro: string;
  endereco: string;
  numero: string;
}

/** Cadastro do cliente em memoria (clientDataCache); pode ainda nao ter chegado. */
interface CadastroLocal {
  city?: string | null;
  neighborhood?: string | null;
  address?: string | null;
  number?: string | null;
}

/**
 * Local que vale para a visita: o cadastro atual do cliente e, sem ele, o que
 * foi gravado no agendamento. O card, a ordem e o filtro de cidade usam este
 * mesmo local; senao a visita apareceria numa cidade e seria filtrada em outra.
 */
export const localDaVisita = (
  visita: ScheduledVisit,
  cadastro?: CadastroLocal | null,
): LocalVisita => ({
  cidade: cadastro?.city || visita.clientCity || "",
  bairro: cadastro?.neighborhood || visita.clientNeighborhood || "",
  endereco: cadastro?.address || visita.clientAddress || "",
  numero: cadastro?.number || visita.clientNumber || "",
});

/**
 * Endereco numa linha so, com o numero. O cadastro quase sempre ja traz o
 * numero no fim ("Rua X, 10"); so acrescenta quando falta.
 */
export const enderecoComNumero = ({ endereco, numero }: LocalVisita): string => {
  const rua = endereco.replace(/^[\s,]+|[\s,]+$/g, "");
  const num = numero.trim();
  if (!rua || !num) return rua || num;
  const fim = rua.slice(rua.lastIndexOf(",") + 1).trim();
  return fim.toLowerCase() === num.toLowerCase() ? rua : `${rua}, ${num}`;
};

/** Cidade sem acento/maiuscula: "CRATEUS" e "Crateús" sao a mesma. */
export const chaveCidade = (cidade: string) => chaveMunicipio(cidade);

/** Bairro com a mesma regra da cidade ("CENTRO" = "Centro"). */
export const chaveBairro = (bairro: string) => chaveMunicipio(bairro);

/** Alfabetica sem acento/maiuscula, "Rua 2" antes de "Rua 10"; vazio no fim. */
const compararTexto = (a: string, b: string): number => {
  const ka = chaveMunicipio(a);
  const kb = chaveMunicipio(b);
  if (!ka || !kb) return ka === kb ? 0 : ka ? -1 : 1;
  return ka.localeCompare(kb, "pt-BR", { numeric: true });
};

/** Cidade > Bairro > Endereco (> numero). */
export const compararPorLocal = (a: LocalVisita, b: LocalVisita): number =>
  compararTexto(a.cidade, b.cidade) ||
  compararTexto(a.bairro, b.bairro) ||
  compararTexto(a.endereco, b.endereco) ||
  compararTexto(a.numero, b.numero);

export interface LocalDoDia {
  chave: string;
  nome: string;
  clientes: number;
  /** Soma do vencido dos clientes do lugar (cada cliente uma vez); 0
   * quando a visita nao traz `vencido`. */
  vencido: number;
}

/** `vencido`: divida vencida de hoje do cliente (18/12, soma por
 * cidade/bairro nas pilulas da agenda). */
type VisitaComLocal = {
  clientDocument: string;
  local: LocalVisita;
  vencido?: number;
};

/** Clientes (distintos) por lugar, do que tem mais para o que tem menos. */
const contarClientes = (
  visitas: VisitaComLocal[],
  lugar: (local: LocalVisita) => string,
  semNome: string,
): LocalDoDia[] => {
  const porLugar = new Map<
    string,
    { nome: string; docs: Set<string>; vencido: number }
  >();
  visitas.forEach(({ clientDocument, local, vencido }) => {
    const chave = chaveMunicipio(lugar(local));
    let atual = porLugar.get(chave);
    if (!atual) {
      atual = {
        nome: chave ? lugar(local).trim() : semNome,
        docs: new Set(),
        vencido: 0,
      };
      porLugar.set(chave, atual);
    }
    // Cliente com duas visitas no mesmo lugar: a divida conta uma vez so.
    if (atual.docs.has(clientDocument)) return;
    atual.docs.add(clientDocument);
    atual.vencido += vencido ?? 0;
  });
  return [...porLugar]
    .map(([chave, { nome, docs, vencido }]) => ({
      chave,
      nome,
      clientes: docs.size,
      vencido: Math.round(vencido * 100) / 100,
    }))
    .sort(
      (a, b) => b.clientes - a.clientes || a.nome.localeCompare(b.nome, "pt-BR"),
    );
};

export const clientesPorCidade = (visitas: VisitaComLocal[]) =>
  contarClientes(visitas, (l) => l.cidade, "Sem cidade");

/** Passe so as visitas de uma cidade: "Centro" existe em quase todas. */
export const clientesPorBairro = (visitas: VisitaComLocal[]) =>
  contarClientes(visitas, (l) => l.bairro, "Sem bairro");
