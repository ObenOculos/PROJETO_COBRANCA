import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Handshake,
  History,
  Lock,
  RotateCcw,
  Swords,
  UserCheck,
  X,
} from "lucide-react";
import {
  ItemSimulacao,
  MotivoFica,
  motivoFica,
} from "../../config/distribuicaoMotivos";
import { MarcaSelecao } from "../common/KitListaGestor";

// Distribuicao (17/12/2026): "por que estes clientes nao mudam" na simulacao.
// Antes a simulacao pulava sem linha quem ficava com o cobrador atual (caso
// real: 230 clientes estimados na faixa do Alvaro, nenhum na simulacao). A
// RPC agora devolve 'mantido' com o motivo; aqui eles aparecem agrupados por
// motivo e "de -> para", com a explicacao, e o gestor pode autorizar a troca
// mesmo assim (modal de alerta). Acordo ativo nunca muda.

const MOTIVO_FICA: Record<
  MotivoFica,
  {
    titulo: string;
    explica: string;
    seAutorizar: string | null;
    icone: React.ElementType;
  }
> = {
  agendamento_ativo: {
    titulo: "Tem agendamento com o cobrador atual",
    explica:
      "Existe visita ou contato agendado em aberto com quem já cobra o cliente.",
    seAutorizar:
      "O agendamento vai junto para o novo cobrador, na mesma data. Avise os dois.",
    icone: CalendarClock,
  },
  acao_recente: {
    titulo: "O cobrador atual agiu nos últimos 30 dias",
    explica:
      "Contato, pagamento, acordo, visita ou atribuição manual feita pelo gestor nos últimos 30 dias. A regra deixa o cliente com quem está trabalhando nele.",
    seAutorizar:
      "O trabalho em andamento passa para o novo cobrador. O histórico de contatos continua na ficha.",
    icone: History,
  },
  faixa_do_dono: {
    titulo: "Duas faixas cobrem o mesmo cliente",
    explica:
      "A faixa do cobrador atual também cobre este atraso nesta loja (faixas em conflito). Ele fica com quem já tem.",
    seAutorizar:
      "Sai de quem tem a faixa em conflito. Vale corrigir as faixas na Cobertura por loja.",
    icone: Swords,
  },
  retido: {
    titulo: "Está com um cobrador sem faixa",
    explica:
      "O cliente está na carteira de quem não tem faixa cadastrada (carteira manual). A distribuição só tira de lá com a sua escolha.",
    seAutorizar:
      "Todos os clientes cobertos por faixa saem deste cobrador para o dono da faixa.",
    icone: UserCheck,
  },
  acordo_ativo: {
    titulo: "Tem acordo ativo",
    explica:
      "O acordo fica com quem negociou até terminar ou quebrar. Esse motivo não pode ser liberado aqui.",
    seAutorizar: null,
    icone: Handshake,
  },
};

const ORDEM: MotivoFica[] = [
  "acao_recente",
  "agendamento_ativo",
  "faixa_do_dono",
  "retido",
  "acordo_ativo",
];

interface Grupo {
  chave: string;
  motivo: MotivoFica;
  de: string | null;
  para: string | null;
  itens: ItemSimulacao[];
}

export interface Autorizacao {
  motivo: MotivoFica;
  de: string | null;
  para: string | null;
  docs: string[];
}

const ModalAlerta: React.FC<{
  titulo: string;
  onFechar: () => void;
  onConfirmar: () => void;
  confirmar: string;
  perigo?: boolean;
  children: React.ReactNode;
}> = ({ titulo, onFechar, onConfirmar, confirmar, perigo, children }) =>
  createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
      >
        <div className="flex items-start gap-3 border-b border-gray-200 px-5 py-4 dark:border-dark-border">
          <AlertTriangle
            className={`mt-0.5 h-5 w-5 shrink-0 ${perigo ? "text-red-600" : "text-amber-600"}`}
          />
          <h3 className="flex-1 font-bold text-gray-900 dark:text-dark-text">
            {titulo}
          </h3>
          <button
            type="button"
            onClick={onFechar}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4 text-sm text-gray-700 dark:text-dark-text">
          {children}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-dark-border">
          <button
            type="button"
            onClick={onFechar}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
              perigo
                ? "bg-red-600 hover:bg-red-700"
                : "bg-amber-600 hover:bg-amber-700"
            }`}
          >
            {confirmar}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );

export { ModalAlerta };

const SimulacaoNaoMudam: React.FC<{
  itens: ItemSimulacao[];
  nomePorId: Map<string, string>;
  autorizados: Autorizacao[];
  retirarDe: Set<string>;
  desabilitado: boolean;
  onAutorizar: (a: Autorizacao) => void;
  onDesfazer: (indice: number) => void;
  onAlternarRetirarDe: (id: string) => void;
}> = ({
  itens,
  nomePorId,
  autorizados,
  retirarDe,
  desabilitado,
  onAutorizar,
  onDesfazer,
  onAlternarRetirarDe,
}) => {
  const [aberto, setAberto] = useState<string | null>(null);
  const [pedido, setPedido] = useState<Grupo | null>(null);
  // Clientes DESMARCADOS por grupo (padrao: todos marcados). Autorizar leva
  // so os marcados -- o gestor escolhe um a um se quiser.
  const [fora, setFora] = useState<Record<string, Set<string>>>({});
  const marcadosDo = (g: Grupo) =>
    g.itens.filter((i) => !fora[g.chave]?.has(i.documento));
  const alternar = (g: Grupo, doc: string) =>
    setFora((prev) => {
      const s = new Set(prev[g.chave] ?? []);
      if (s.has(doc)) s.delete(doc);
      else s.add(doc);
      return { ...prev, [g.chave]: s };
    });
  const alternarTodos = (g: Grupo) =>
    setFora((prev) => ({
      ...prev,
      [g.chave]:
        (prev[g.chave]?.size ?? 0) === 0
          ? new Set(g.itens.map((i) => i.documento))
          : new Set(),
    }));
  const nome = (id: string | null) =>
    id ? (nomePorId.get(id) ?? "Cobrador") : "Sem cobrador";

  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    itens.forEach((i) => {
      const motivo = motivoFica(i);
      if (!motivo) return;
      // Retido: a escolha e por cobrador (retirar dele), nao por destino.
      const para = motivo === "retido" ? null : i.cobrador_destino;
      const chave = `${motivo}|${i.cobrador_atual ?? ""}|${para ?? ""}`;
      const g = m.get(chave);
      if (g) g.itens.push(i);
      else
        m.set(chave, {
          chave,
          motivo,
          de: i.cobrador_atual,
          para,
          itens: [i],
        });
    });
    return Array.from(m.values()).sort(
      (a, b) =>
        ORDEM.indexOf(a.motivo) - ORDEM.indexOf(b.motivo) ||
        b.itens.length - a.itens.length,
    );
  }, [itens]);

  const total = grupos.reduce((t, g) => t + g.itens.length, 0);
  // Retirada ja marcada que, depois de simular de novo, nao tem mais retido
  // (os clientes viraram troca): continua aparecendo para poder desmarcar.
  const retiradasSemGrupo = Array.from(retirarDe).filter(
    (id) => !grupos.some((g) => g.motivo === "retido" && g.de === id),
  );
  if (total === 0 && autorizados.length === 0 && retiradasSemGrupo.length === 0)
    return null;

  const podeAutorizar = (g: Grupo) =>
    g.motivo !== "acordo_ativo" && (g.motivo === "retido" || g.para !== null);

  const confirmarPedido = () => {
    if (!pedido) return;
    if (pedido.motivo === "retido") {
      if (pedido.de) onAlternarRetirarDe(pedido.de);
    } else {
      onAutorizar({
        motivo: pedido.motivo,
        de: pedido.de,
        para: pedido.para,
        docs: pedido.itens.map((i) => i.documento),
      });
    }
    setPedido(null);
  };

  return (
    <div className="space-y-3">
      {autorizados.length + retiradasSemGrupo.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-900/20">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            Você autorizou mudar mesmo com a regra
          </p>
          <ul className="mt-1.5 space-y-1">
            {autorizados.map((a, i) => (
              <li
                key={`${a.motivo}-${a.de}-${a.para}`}
                className="flex flex-wrap items-center gap-x-2 text-xs text-amber-900 dark:text-amber-200"
              >
                <strong>{a.docs.length}</strong> de {nome(a.de)} para{" "}
                {nome(a.para)} · {MOTIVO_FICA[a.motivo].titulo.toLowerCase()}
                <button
                  type="button"
                  disabled={desabilitado}
                  onClick={() => onDesfazer(i)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold hover:bg-amber-100 disabled:opacity-50 dark:hover:bg-amber-900/40"
                >
                  <RotateCcw className="h-3 w-3" />
                  Desfazer
                </button>
              </li>
            ))}
            {retiradasSemGrupo.map((id) => (
              <li
                key={id}
                className="flex flex-wrap items-center gap-x-2 text-xs text-amber-900 dark:text-amber-200"
              >
                Retirar de {nome(id)} os clientes cobertos por faixa
                <button
                  type="button"
                  disabled={desabilitado}
                  onClick={() => onAlternarRetirarDe(id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold hover:bg-amber-100 disabled:opacity-50 dark:hover:bg-amber-900/40"
                >
                  <RotateCcw className="h-3 w-3" />
                  Desfazer
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] text-amber-800 dark:text-amber-300">
            Fica no histórico de atribuições como &quot;distribuição autorizada
            pelo gestor&quot;.
          </p>
        </div>
      )}

      {total > 0 &&
        ORDEM.filter((m) => grupos.some((g) => g.motivo === m)).map((m) => {
          const info = MOTIVO_FICA[m];
          const Icone = info.icone;
          const doMotivo = grupos.filter((g) => g.motivo === m);
          const qtd = doMotivo.reduce((t, g) => t + g.itens.length, 0);
          return (
            <section
              key={m}
              className="overflow-hidden rounded-xl border border-gray-200 dark:border-dark-border"
            >
              <header className="flex items-start gap-3 bg-gray-50 px-4 py-3 dark:bg-dark-bg">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-gray-500 ring-1 ring-gray-200 dark:bg-dark-bg-secondary dark:ring-dark-border">
                  <Icone className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 dark:text-dark-text">
                    {info.titulo}
                    <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs tabular-nums text-gray-600 ring-1 ring-gray-200 dark:bg-dark-bg-secondary dark:text-dark-text-secondary dark:ring-dark-border">
                      {qtd.toLocaleString("pt-BR")}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-dark-text-secondary">
                    {info.explica}
                  </p>
                </div>
              </header>
              <ul className="divide-y divide-gray-100 dark:divide-dark-border">
                {doMotivo.map((g) => {
                  const marcadoRetirar =
                    g.motivo === "retido" && !!g.de && retirarDe.has(g.de);
                  return (
                    <li key={g.chave} className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="w-12 text-right text-base font-bold tabular-nums text-gray-900 dark:text-dark-text">
                          {g.itens.length}
                        </span>
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
                          <span className="truncate text-gray-700 dark:text-dark-text-secondary">
                            {nome(g.de)}
                          </span>
                          {g.para && (
                            <>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                              <span className="truncate font-semibold text-gray-900 dark:text-dark-text">
                                {nome(g.para)}
                              </span>
                            </>
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setAberto(aberto === g.chave ? null : g.chave)
                            }
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 dark:text-dark-text-secondary dark:hover:bg-dark-bg"
                          >
                            Ver clientes
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${aberto === g.chave ? "rotate-180" : ""}`}
                            />
                          </button>
                          {podeAutorizar(g) ? (
                            <button
                              type="button"
                              disabled={
                                desabilitado ||
                                (g.motivo !== "retido" &&
                                  marcadosDo(g).length === 0)
                              }
                              onClick={() =>
                                marcadoRetirar && g.de
                                  ? onAlternarRetirarDe(g.de)
                                  : setPedido({ ...g, itens: marcadosDo(g) })
                              }
                              className={`min-w-[8.5rem] rounded-lg px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                                marcadoRetirar
                                  ? "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-200"
                                  : "border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text dark:hover:bg-dark-bg"
                              }`}
                            >
                              {g.motivo === "retido"
                                ? marcadoRetirar
                                  ? "Retirada · desfazer"
                                  : "Retirar dele"
                                : marcadosDo(g).length === g.itens.length
                                  ? "Mudar mesmo assim"
                                  : `Mudar ${marcadosDo(g).length} de ${g.itens.length}`}
                            </button>
                          ) : (
                            <span className="inline-flex min-w-[8.5rem] items-center justify-center gap-1 px-2 text-xs text-gray-400">
                              <Lock className="h-3 w-3" />
                              não muda
                            </span>
                          )}
                        </div>
                      </div>
                      {aberto === g.chave && (
                        <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-gray-100 dark:border-dark-border">
                          <table className="w-full text-xs">
                            <thead className="sticky top-0 bg-gray-50 text-gray-500 dark:bg-dark-bg">
                              <tr>
                                {podeAutorizar(g) && g.motivo !== "retido" && (
                                  <th className="w-8 px-3 py-1.5">
                                    <MarcaSelecao
                                      marcado={
                                        marcadosDo(g).length === g.itens.length
                                      }
                                      parcial={
                                        marcadosDo(g).length > 0 &&
                                        marcadosDo(g).length < g.itens.length
                                      }
                                      onChange={() => alternarTodos(g)}
                                      titulo="Marcar ou desmarcar todos"
                                    />
                                  </th>
                                )}
                                <th className="px-3 py-1.5 text-left">
                                  Cliente
                                </th>
                                <th className="px-3 py-1.5 text-left">Loja</th>
                                <th className="px-3 py-1.5 text-right">
                                  Atraso
                                </th>
                                {g.motivo === "retido" && (
                                  <th className="px-3 py-1.5 text-left">
                                    Iria para
                                  </th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                              {g.itens.slice(0, 300).map((i) => (
                                <tr key={i.documento}>
                                  {podeAutorizar(g) &&
                                    g.motivo !== "retido" && (
                                      <td className="px-3 py-1">
                                        <MarcaSelecao
                                          marcado={
                                            !fora[g.chave]?.has(i.documento)
                                          }
                                          onChange={() =>
                                            alternar(g, i.documento)
                                          }
                                        />
                                      </td>
                                    )}
                                  <td className="px-3 py-1 text-gray-900 dark:text-dark-text">
                                    {i.cliente ?? i.documento}
                                    {i.bloqueado_por === "agendamento_ativo" &&
                                      g.motivo === "retido" && (
                                        <span className="ml-1 text-gray-400">
                                          · agendamento ativo
                                        </span>
                                      )}
                                  </td>
                                  <td className="px-3 py-1 text-gray-600 dark:text-dark-text-secondary">
                                    {i.loja ?? "—"}
                                  </td>
                                  <td className="px-3 py-1 text-right tabular-nums">
                                    {i.atraso}d
                                  </td>
                                  {g.motivo === "retido" && (
                                    <td className="px-3 py-1 text-gray-600 dark:text-dark-text-secondary">
                                      {nome(i.cobrador_destino)}
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {g.itens.length > 300 && (
                            <p className="px-3 py-1.5 text-[11px] text-gray-500">
                              Mostrando 300 de {g.itens.length}.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

      {pedido && (
        <ModalAlerta
          titulo={
            pedido.motivo === "retido"
              ? `Retirar clientes de ${nome(pedido.de)}?`
              : `Mudar ${pedido.itens.length} ${pedido.itens.length === 1 ? "cliente" : "clientes"} mesmo com a regra?`
          }
          confirmar={
            pedido.motivo === "retido"
              ? "Sim, retirar"
              : "Sim, autorizar a mudança"
          }
          onFechar={() => setPedido(null)}
          onConfirmar={confirmarPedido}
        >
          <p>
            <strong>{pedido.itens.length}</strong>{" "}
            {pedido.itens.length === 1 ? "cliente" : "clientes"} de{" "}
            <strong>{nome(pedido.de)}</strong>
            {pedido.para && (
              <>
                {" "}
                para <strong>{nome(pedido.para)}</strong>
              </>
            )}
            .
          </p>
          <div className="rounded-lg bg-gray-50 p-3 dark:bg-dark-bg">
            <p className="text-xs font-semibold text-gray-500">
              Por que não mudava
            </p>
            <p>{MOTIVO_FICA[pedido.motivo].explica}</p>
          </div>
          {MOTIVO_FICA[pedido.motivo].seAutorizar && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
              <p className="text-xs font-semibold">Se autorizar</p>
              <p>{MOTIVO_FICA[pedido.motivo].seAutorizar}</p>
            </div>
          )}
          {pedido.motivo !== "agendamento_ativo" && (
            <p className="text-xs text-gray-600 dark:text-dark-text-secondary">
              Se algum desses clientes tiver agendamento em aberto, o
              agendamento também vai para o novo cobrador.
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
            Nada muda agora: a simulação é refeita e você confere antes de
            aplicar. Clientes com acordo ativo nunca mudam.
          </p>
        </ModalAlerta>
      )}
    </div>
  );
};

export default SimulacaoNaoMudam;
