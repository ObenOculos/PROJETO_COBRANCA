import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase";
import type { SituacaoCheque } from "./situacao";

// Rastreio de cheques (docs/PLANO_CHEQUES.md). Toda gravacao passa pelas
// funcoes do banco (migration 20261223000011), que conferem perfil e ordem dos
// passos. As fotos ficam no bucket privado "cheques".

// As tabelas novas ainda nao estao em types/database.types.
const db = supabase as unknown as SupabaseClient;
const BUCKET = "cheques";
const PAGINA = 1000;

export interface Cheque {
  id: string;
  cliente_documento: string;
  cliente_nome: string;
  emissor_nome: string;
  emissor_documento: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  numero: string;
  valor: number;
  vencimento: string;
  remetente: string;
  observacao: string | null;
  foto_frente: string;
  foto_verso: string | null;
  situacao: SituacaoCheque;
  desde: string;
  destino_id: number | null;
  destino_tipo: TipoDestino | null;
  destino_nome: string | null;
  compensa_em: string | null;
  /** Baixa em cheque no Ciclone ("<empresa>-<numero>"). */
  baixa_erp: string | null;
}

/** Baixa em cheque do Ciclone: uma por cheque, na data dele. */
export interface BaixaCheque {
  baixa: string;
  documento: string;
  cliente: string;
  codigo: string | null;
  data_cheque: string;
  valor: number;
  observacao: string | null;
  titulos: string | null;
  /** A divida do cliente ja voltou por causa deste cheque. */
  voltou: boolean;
  cheque_id: string | null;
}

export type TipoDestino = "fornecedor" | "conta";

export interface Destino {
  id: number;
  tipo: TipoDestino;
  nome: string;
  ativo: boolean;
}

export interface Movimento {
  id: number;
  tipo: string;
  destino_tipo: TipoDestino | null;
  destino_nome: string | null;
  data_fato: string;
  detalhe: string | null;
  usuario: string;
}

export interface ClienteBusca {
  documento: string;
  nome: string;
  razao_social: string | null;
  codigo: string | null;
}

export interface DadosCheque {
  numero: string;
  valor: number;
  vencimento: string;
  remetente: string;
  emissorNome: string;
  emissorDocumento: string;
  banco: string;
  agencia: string;
  conta: string;
  observacao: string;
}

export interface NovoCheque extends DadosCheque {
  documento: string;
  frente: File;
  verso: File | null;
  baixa: string | null;
}

async function rpc<T>(nome: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(nome, args);
  if (error) throw error;
  return data as T;
}

export async function listarCheques(): Promise<Cheque[]> {
  const todos: Cheque[] = [];
  for (let de = 0; ; de += PAGINA) {
    // A funcao ordena por vencimento; `id` por ultimo deixa a ordem unica.
    const { data, error } = await db
      .rpc("listar_cheques")
      .order("vencimento")
      .order("id")
      .range(de, de + PAGINA - 1);
    if (error) throw error;
    const lote = (data ?? []) as Cheque[];
    todos.push(...lote.map((c) => ({ ...c, valor: Number(c.valor) })));
    if (lote.length < PAGINA) return todos;
  }
}

export async function listarBaixas(): Promise<BaixaCheque[]> {
  const linhas = await rpc<BaixaCheque[]>("listar_baixas_cheque");
  return linhas.map((b) => ({ ...b, valor: Number(b.valor) }));
}

export async function listarDestinos(): Promise<Destino[]> {
  const { data, error } = await db
    .from("cheque_destinos")
    .select("id, tipo, nome, ativo")
    .order("nome")
    .order("id");
  if (error) throw error;
  return (data ?? []) as Destino[];
}

export async function listarMovimentos(chequeId: string): Promise<Movimento[]> {
  const { data, error } = await db
    .from("cheque_movimentos")
    .select("id, tipo, destino_tipo, destino_nome, data_fato, detalhe, autor:users(name)")
    .eq("cheque_id", chequeId)
    .order("id");
  if (error) throw error;
  type Linha = Omit<Movimento, "usuario"> & { autor: { name: string } | null };
  return ((data ?? []) as unknown as Linha[]).map(({ autor, ...m }) => ({
    ...m,
    usuario: autor?.name ?? "",
  }));
}

export const buscarClientes = (busca: string) =>
  rpc<ClienteBusca[]>("buscar_cliente_cheque", { p_busca: busca });

export const definirDestino = (cheque: string, destino: number) =>
  rpc<null>("definir_destino_cheque", { p_cheque: cheque, p_destino: destino });

/** id null = novo. */
export const salvarDestino = (
  id: number | null,
  tipo: TipoDestino,
  nome: string,
  ativo = true,
) => rpc<number>("salvar_destino_cheque", { p_id: id, p_tipo: tipo, p_nome: nome, p_ativo: ativo });

export const confirmarSaida = (cheque: string, detalhe: string) =>
  rpc<null>("confirmar_saida_cheque", { p_cheque: cheque, p_detalhe: detalhe || null });

export const devolverCheque = (cheque: string, motivo: string) =>
  rpc<null>("devolver_cheque", { p_cheque: cheque, p_motivo: motivo });

export const cancelarCheque = (cheque: string, motivo: string) =>
  rpc<null>("cancelar_cheque", { p_cheque: cheque, p_motivo: motivo });

/** Gestor: foi engano, ou o cheque reenviado compensou. A divida sai de novo. */
export const desfazerDevolucao = (cheque: string, motivo: string) =>
  rpc<null>("desfazer_devolucao_cheque", { p_cheque: cheque, p_motivo: motivo });

export const vincularCheque = (cheque: string, baixa: string) =>
  rpc<null>("vincular_cheque", { p_cheque: cheque, p_baixa: baixa });

export const desvincularCheque = (cheque: string, motivo: string) =>
  rpc<null>("desvincular_cheque", { p_cheque: cheque, p_motivo: motivo });

const parametros = (c: DadosCheque) => ({
  p_numero: c.numero,
  p_valor: c.valor,
  p_vencimento: c.vencimento,
  p_remetente: c.remetente,
  p_emissor_nome: c.emissorNome || null,
  p_emissor_documento: c.emissorDocumento || null,
  p_banco: c.banco || null,
  p_agencia: c.agencia || null,
  p_conta: c.conta || null,
  p_observacao: c.observacao || null,
});

export const corrigirCheque = (cheque: string, motivo: string, dados: DadosCheque) =>
  rpc<null>("corrigir_cheque", { p_cheque: cheque, p_motivo: motivo, ...parametros(dados) });

/** Links temporarios (10 min) das fotos do cheque. */
export async function linksDasFotos(caminhos: string[]): Promise<string[]> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(caminhos, 600);
  if (error) throw error;
  return data.map((d) => d.signedUrl);
}

/** Foto de celular tem 4-10 MB: reduz para JPEG de ate 1800 px, legivel. */
async function reduzirFoto(arquivo: File): Promise<Blob> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement("canvas");
    tela.width = Math.round(img.naturalWidth * escala);
    tela.height = Math.round(img.naturalHeight * escala);
    const ctx = tela.getContext("2d");
    if (!ctx) throw new Error("sem canvas");
    ctx.drawImage(img, 0, 0, tela.width, tela.height);
    const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) throw new Error("sem imagem");
    return blob;
  } catch {
    throw new Error("Não foi possível ler a foto. Tire outra ou use uma imagem JPG.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function enviarFoto(arquivo: File, lado: string): Promise<string> {
  const blob = await reduzirFoto(arquivo);
  const caminho = `${crypto.randomUUID()}-${lado}.jpg`;
  const { error } = await db.storage
    .from(BUCKET)
    .upload(caminho, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("A foto não foi enviada. Confira a internet e tente de novo.");
  return caminho;
}

export async function cadastrarCheque(c: NovoCheque): Promise<string> {
  const [frente, verso] = await Promise.all([
    enviarFoto(c.frente, "frente"),
    c.verso ? enviarFoto(c.verso, "verso") : Promise.resolve(null),
  ]);
  const args = {
    p_documento: c.documento,
    p_foto_frente: frente,
    p_foto_verso: verso,
    ...parametros(c),
  };
  return c.baixa
    ? rpc<string>("cadastrar_cheque_da_baixa", { p_baixa: c.baixa, ...args })
    : rpc<string>("cadastrar_cheque", args);
}

export function mensagemErro(e: unknown): string {
  const m = (e as { message?: string } | null)?.message;
  if (!m || /fetch|network/i.test(m)) return "Sem conexão. Tente de novo.";
  return m;
}
