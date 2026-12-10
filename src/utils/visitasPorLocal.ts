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

export interface CidadeDoDia {
  chave: string;
  nome: string;
  clientes: number;
}

/** Clientes (distintos) por cidade, da que tem mais para a que tem menos. */
export const clientesPorCidade = (
  visitas: { clientDocument: string; local: LocalVisita }[],
): CidadeDoDia[] => {
  const porCidade = new Map<string, { nome: string; docs: Set<string> }>();
  visitas.forEach(({ clientDocument, local }) => {
    const chave = chaveCidade(local.cidade);
    const atual = porCidade.get(chave);
    if (atual) atual.docs.add(clientDocument);
    else
      porCidade.set(chave, {
        nome: chave ? local.cidade.trim() : "Sem cidade",
        docs: new Set([clientDocument]),
      });
  });
  return [...porCidade]
    .map(([chave, { nome, docs }]) => ({ chave, nome, clientes: docs.size }))
    .sort(
      (a, b) => b.clientes - a.clientes || a.nome.localeCompare(b.nome, "pt-BR"),
    );
};
