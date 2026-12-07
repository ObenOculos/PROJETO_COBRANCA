import React, { useEffect, useMemo, useState } from "react";
import { CalendarClock, Clock, FileText, MessageCircle, Phone, PhoneCall, Send, TrendingDown } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { supabase } from "../../lib/supabase";
import { ClientGroup, isCollectorType } from "../../types";
import {
  clientBalanceSplit,
  clientMaxOverdueDays,
  clientReferenceStore,
  hasInstallmentBalance,
  primeiraParcelaNaoPaga,
  round2,
} from "../../filters/clientStatus";
import { encargoCliente } from "../../filters/encargos";
import { formatCurrency } from "../../utils/formatters";
import { abrirWhatsApp } from "../../utils/whatsapp";
import { razaoSocialDistinta } from "../../utils/clienteNome";
import { comRetentativa } from "../../utils/supabaseRetry";
import { ATTEMPT_RESULT_LABELS } from "../../config/collectionAttempts";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { CampoBusca } from "../common/KitListaGestor";
import { CobradorOptions } from "../common/CobradorOptions";
import { SaldoAberto } from "../common/SaldoAberto";
import { CardSimples } from "./ResumoEmpresa";
import ClientDetailModal from "./ClientDetailModal";
import EncaminharClienteModal from "./EncaminharClienteModal";
import {
  ChanceRecuperacao,
  FAIXA_CHANCE_LABEL,
  chanceRecuperacao,
  valorProvavel,
} from "../../filters/chanceRecuperacao";

// Maiores devedores (pedido do dono, 02/12): lista de trabalho do gestor,
// aba da Atribuicao. Ranking dos clientes com VENCIDO, com valor atualizado
// (multa + juros de filters/encargos), contatos, cobrador e ultimo contato.
// O gestor atende pela Ficha (o cliente continua com o cobrador -- decisao
// do usuario 02/12). Etapa 2: Encaminhar (EncaminharClienteModal) --
// prioridade com recado para o cobrador atual ou troca com confirmacao.
// Etapa 3: chance de recuperacao (filters/chanceRecuperacao) e ordem por
// valor provavel.

type Ordem = "vencido" | "provavel" | "atualizado" | "mais_atraso" | "atraso_recente";

const ORDENS: { id: Ordem; rotulo: string }[] = [
  { id: "vencido", rotulo: "Maior vencido" },
  { id: "provavel", rotulo: "Maior valor provável de recuperar" },
  { id: "atualizado", rotulo: "Maior valor atualizado" },
  { id: "mais_atraso", rotulo: "Mais dias em atraso" },
  { id: "atraso_recente", rotulo: "Atraso mais recente" },
];

const QUANTIDADES = [20, 50, 100] as const;
/** Aba Atraso recente: mostra todos os da selecao (0 = todos). */
const QUANTIDADES_RECENTES = [50, 100, 0] as const;

/** Atraso recente (07/12): "venceu ha ate N dias" (0 = qualquer atraso, para
 * usar so o filtro da 1a parcela). Atraso = parcela vencida mais antiga
 * (clientMaxOverdueDays): quem tem parcela velha em aberto nao e recente. */
const DIAS_RECENTES = [5, 10, 15, 30, 0] as const;
const PADRAO_DIAS_RECENTES = 10;

/** Valor do filtro de cobrador para quem esta sem cobrador. */
const SEM_COBRADOR = "__sem__";

interface Devedor {
  grupo: ClientGroup;
  vencido: number;
  aVencer: number;
  encargo: number;
  atualizado: number;
  dias: number;
  loja: string | null;
  cobradorId: string | null;
  telefone: string;
  chance: ChanceRecuperacao;
  provavel: number;
  primeiraNaoPaga: boolean;
}

const CHIP_CHANCE: Record<ChanceRecuperacao["faixa"], string> = {
  alta: "bg-green-50 text-green-700 border-green-200",
  media: "bg-amber-50 text-amber-700 border-amber-200",
  baixa: "bg-gray-50 text-gray-500 border-gray-200",
};

interface UltimoContato {
  data: string;
  resultado: string;
  quemId: string | null;
}

/** Cobrador do cliente: o dono da maioria das parcelas em aberto. */
const cobradorDoCliente = (g: ClientGroup): string | null => {
  const conta = new Map<string, number>();
  g.sales?.forEach((s) =>
    s.installments?.forEach((i) => {
      if (!i.user_id || !hasInstallmentBalance(i)) return;
      conta.set(i.user_id, (conta.get(i.user_id) || 0) + 1);
    }),
  );
  let melhor: string | null = null;
  let n = 0;
  conta.forEach((v, id) => {
    if (v > n) {
      n = v;
      melhor = id;
    }
  });
  return melhor;
};

const rotuloLoja = (loja: string) =>
  loja === "Focco Brasil" ? "Focco Brasil (Ciclone)" : loja;

const dataBr = (d: string) => {
  const [y, m, dia] = d.slice(0, 10).split("-");
  return `${dia}/${m}/${y}`;
};

/** `recentes` (07/12): aba Atraso recente da Atribuicao -- a mesma lista, so
 * com quem venceu ha poucos dias, para cobrar antes de virar divida velha. */
const MaioresDevedores: React.FC<{ recentes?: boolean }> = ({ recentes = false }) => {
  const { getClientGroups, acordoAtivoOverdueMap, users, scheduledVisits, clientesRegistry } =
    useCollection();
  const [encaminhar, setEncaminhar] = useState<Devedor | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [loja, setLoja] = useState("");
  const [cobrador, setCobrador] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("vencido");
  const [quantos, setQuantos] = useState<number>(recentes ? 100 : 20);
  const [ateDias, setAteDias] = useState<number>(recentes ? PADRAO_DIAS_RECENTES : 0);
  const [soPrimeira, setSoPrimeira] = useState(false);
  const [ficha, setFicha] = useState<ClientGroup | null>(null);
  const [contatos, setContatos] = useState<Record<string, UltimoContato | null>>({});
  // Sobe ao fechar a Ficha: rele o ultimo contato de quem foi atendido.
  const [versaoContatos, setVersaoContatos] = useState(0);

  const nomePorId = useMemo(
    () => new Map(users.map((u) => [u.id, u])),
    [users],
  );
  const cobradores = useMemo(
    () => users.filter((u) => isCollectorType(u.type) && u.active !== false),
    [users],
  );

  // Todos os clientes com vencido (base do ranking e dos filtros).
  const devedores = useMemo<Devedor[]>(() => {
    const lista: Devedor[] = [];
    getClientGroups().forEach((g) => {
      const saldo = clientBalanceSplit(g, acordoAtivoOverdueMap);
      if (saldo.vencido <= 0.01) return;
      const enc = encargoCliente(g, acordoAtivoOverdueMap)?.encargo ?? 0;
      const dias = clientMaxOverdueDays(g, acordoAtivoOverdueMap);
      const chance = chanceRecuperacao(g, dias);
      lista.push({
        grupo: g,
        vencido: saldo.vencido,
        aVencer: saldo.aVencer,
        encargo: enc,
        atualizado: round2(saldo.vencido + enc),
        dias,
        loja: clientReferenceStore(g),
        cobradorId: cobradorDoCliente(g),
        telefone: g.mobile || g.phone || "",
        chance,
        provavel: valorProvavel(saldo.vencido, chance),
        primeiraNaoPaga: primeiraParcelaNaoPaga(g, acordoAtivoOverdueMap),
      });
    });
    return lista;
  }, [getClientGroups, acordoAtivoOverdueMap]);

  const lojas = useMemo(
    () =>
      Array.from(new Set(devedores.map((d) => d.loja).filter(Boolean) as string[])).sort(
        (a, b) => (a === "Focco Brasil" ? -1 : b === "Focco Brasil" ? 1 : a.localeCompare(b)),
      ),
    [devedores],
  );

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = termo.replace(/\D/g, "");
    return devedores.filter((d) => {
      if (loja && d.loja !== loja) return false;
      if (ateDias > 0 && d.dias > ateDias) return false;
      if (soPrimeira && !d.primeiraNaoPaga) return false;
      if (cobrador === SEM_COBRADOR ? d.cobradorId : cobrador && d.cobradorId !== cobrador)
        return false;
      if (termo) {
        const nome = (d.grupo.client || "").toLowerCase().includes(termo);
        const doc = digitos.length >= 3 && d.grupo.document.replace(/\D/g, "").includes(digitos);
        if (!nome && !doc) return false;
      }
      return true;
    });
  }, [devedores, loja, cobrador, busca, ateDias, soPrimeira]);

  const ranking = useMemo(() => {
    const ord = filtrados.slice();
    const por: Record<Ordem, (a: Devedor, b: Devedor) => number> = {
      vencido: (a, b) => b.vencido - a.vencido,
      provavel: (a, b) => b.provavel - a.provavel || b.vencido - a.vencido,
      atualizado: (a, b) => b.atualizado - a.atualizado,
      mais_atraso: (a, b) => b.dias - a.dias || b.vencido - a.vencido,
      atraso_recente: (a, b) => a.dias - b.dias || b.vencido - a.vencido,
    };
    ord.sort(por[ordem]);
    return quantos > 0 ? ord.slice(0, quantos) : ord;
  }, [filtrados, ordem, quantos]);

  // Ultimo contato so dos clientes na tela (consulta pequena, por parcela).
  const chaveRanking = ranking.map((d) => d.grupo.document).join("|");
  useEffect(() => {
    const faltam = ranking.filter((d) => !(d.grupo.document in contatos));
    if (faltam.length === 0) return;
    let cancelado = false;
    const docPorParcela = new Map<string, string>();
    faltam.forEach((d) =>
      d.grupo.sales?.forEach((s) =>
        s.installments?.forEach((i) => {
          if (i.id_parcela != null) docPorParcela.set(String(i.id_parcela), d.grupo.document);
        }),
      ),
    );
    const ids = Array.from(docPorParcela.keys());
    (async () => {
      const achados: Record<string, UltimoContato | null> = {};
      faltam.forEach((d) => (achados[d.grupo.document] = null));
      try {
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error } = await comRetentativa(() =>
            supabase
              .from("collection_attempts")
              .select("id, collection_id, date, created_at, result, collector_id, registrado_por_id")
              .in("collection_id", ids.slice(i, i + 200))
              .order("created_at", { ascending: false })
              .order("id", { ascending: true }),
          );
          if (error) throw error;
          (data ?? []).forEach((r) => {
            const doc = docPorParcela.get(String(r.collection_id));
            if (!doc) return;
            const data = String(r.created_at || r.date || "");
            const atual = achados[doc];
            if (!atual || data > atual.data) {
              achados[doc] = {
                data,
                resultado:
                  ATTEMPT_RESULT_LABELS[r.result as keyof typeof ATTEMPT_RESULT_LABELS] ??
                  r.result,
                quemId: r.registrado_por_id || r.collector_id || null,
              };
            }
          });
        }
        if (!cancelado) setContatos((c) => ({ ...c, ...achados }));
      } catch (e) {
        console.error("Maiores devedores: falha ao ler os contatos", e);
      }
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveRanking, versaoContatos]);

  // Agendamento em aberto feito pelo gestor (pedido de prioridade).
  const pedidoGestor = useMemo(() => {
    const m = new Map<string, string>();
    scheduledVisits.forEach((v) => {
      if (v.status === "agendada" && v.scheduled_by_manager_id) m.set(v.clientDocument, v.scheduledDate);
    });
    return m;
  }, [scheduledVisits]);

  const totalSelecao = round2(filtrados.reduce((s, d) => s + d.vencido, 0));
  const somaRanking = round2(ranking.reduce((s, d) => s + d.vencido, 0));
  const encargoRanking = round2(ranking.reduce((s, d) => s + d.encargo, 0));
  const semCobradorRanking = ranking.filter((d) => !d.cobradorId).length;
  const pct = totalSelecao > 0 ? Math.round((somaRanking / totalSelecao) * 100) : 0;

  // Lista como esta na tela (filtros + ordem + Top N) em PDF para baixar
  // (pedido do chefe, 02/12: PDF organizado, so baixar).
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const baixarPdf = async () => {
    if (gerandoPdf || ranking.length === 0) return;
    setGerandoPdf(true);
    try {
      const cobNome =
        cobrador === SEM_COBRADOR
          ? "Sem cobrador"
          : cobrador
            ? nomePorId.get(cobrador)?.name ?? ""
            : "";
      const criterio = [
        `Ordem: ${ORDENS.find((o) => o.id === ordem)?.rotulo ?? ""}`,
        loja ? `Loja: ${rotuloLoja(loja)}` : "Todas as lojas",
        cobNome ? `Cobrador: ${cobNome}` : "Todos os cobradores",
        ateDias > 0 ? `Venceu há até ${ateDias} dias` : "",
        soPrimeira ? "Só 1ª parcela não paga" : "",
        busca.trim() ? `Busca: "${busca.trim()}"` : "",
      ]
        .filter(Boolean)
        .join("  ·  ");
      // Codigo, razao social e vendedor: cadastro do Ciclone (so clientes de
      // la tem). grupo.client e o nome fantasia (utils/clienteNome).
      const linhas = ranking.map((d) => {
        const cad = clientesRegistry.get(d.grupo.document);
        const cob = d.cobradorId ? nomePorId.get(d.cobradorId)?.name : "";
        return {
          codigo: cad?.codigo_cliente_erp?.trim() ?? "",
          documento: d.grupo.document,
          nome: d.grupo.client,
          empresa: razaoSocialDistinta(cad?.razao_social, d.grupo.client) ?? "",
          loja: d.loja ? rotuloLoja(d.loja) : "",
          cobrador: cob ?? "",
          vendedor: cad?.vendedor_responsavel?.trim() ?? "",
          dias: d.dias,
          vencido: d.vencido,
          atualizado: d.atualizado,
        };
      });
      const { gerarMaioresDevedoresPdf, nomeArquivoMaioresDevedores } = await import(
        "../../utils/maioresDevedoresPdf"
      );
      const pdf = await gerarMaioresDevedoresPdf({
        titulo: recentes ? `Atraso recente (${ranking.length} clientes)` : `Top ${ranking.length} devedores`,
        criterio,
        totalVencido: somaRanking,
        totalAtualizado: round2(somaRanking + encargoRanking),
        pct,
        clientesSelecao: filtrados.length,
        linhas,
      });
      pdf.save(nomeArquivoMaioresDevedores());
    } catch (e) {
      console.error("Maiores devedores: falha ao gerar o PDF", e);
      setAviso("Não foi possível gerar o PDF. Tente de novo.");
      window.setTimeout(() => setAviso(null), 5000);
    } finally {
      setGerandoPdf(false);
    }
  };

  const selectCls =
    "rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg py-1.5 pl-2 pr-7 text-sm text-gray-800 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500";

  const primeiraRanking = ranking.filter((d) => d.primeiraNaoPaga).length;

  return (
    <div className="space-y-4">
      <CardSimples
        icon={recentes ? Clock : TrendingDown}
        titulo={
          recentes
            ? ateDias > 0
              ? `Venceu há até ${ateDias} dias`
              : "Atraso recente"
            : `Top ${quantos} devedores`
        }
        tema={recentes ? "indigo" : "red"}
        faixa
        numero={formatCurrency(somaRanking)}
        frase={
          recentes
            ? `vencido de ${ranking.length} ${ranking.length === 1 ? "cliente" : "clientes"}${ranking.length < filtrados.length ? ` (de ${filtrados.length})` : ""}`
            : `${pct}% do vencido de ${filtrados.length} clientes nesta seleção`
        }
        info={
          recentes
            ? "Clientes cuja parcela vencida mais antiga venceu há poucos dias: dá para cobrar antes de virar dívida velha. Soma do vencido sem multa e juros."
            : "Soma do vencido (sem multa e juros) dos clientes da lista. A porcentagem compara com todo o vencido dos clientes que passam nos filtros."
        }
        pilulas={[
          {
            valor: String(primeiraRanking),
            rotulo: "1ª parcela não paga",
            tom: primeiraRanking > 0 ? "red" : "gray",
            hint: "Venda em que a primeira parcela venceu sem nada pago",
          },
          {
            valor: formatCurrency(round2(somaRanking + encargoRanking)),
            rotulo: "com multa e juros",
            tom: "red",
          },
          {
            valor: String(semCobradorRanking),
            rotulo: "sem cobrador",
            tom: semCobradorRanking > 0 ? "amber" : "gray",
          },
        ]}
      />

      <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 dark:border-dark-border p-3">
          <CampoBusca valor={busca} onChange={setBusca} />
          <select value={loja} onChange={(e) => setLoja(e.target.value)} className={selectCls}>
            <option value="">Todas as lojas</option>
            {lojas.map((l) => (
              <option key={l} value={l}>
                {rotuloLoja(l)}
              </option>
            ))}
          </select>
          <select value={cobrador} onChange={(e) => setCobrador(e.target.value)} className={selectCls}>
            <option value="">Todos os cobradores</option>
            <option value={SEM_COBRADOR}>Sem cobrador</option>
            <CobradorOptions cobradores={cobradores} />
          </select>
          {recentes && (
            <select
              value={ateDias}
              onChange={(e) => setAteDias(Number(e.target.value))}
              className={selectCls}
              title="Dias desde o vencimento da parcela vencida mais antiga"
            >
              {DIAS_RECENTES.map((n) => (
                <option key={n} value={n}>
                  {n > 0 ? `Venceu há até ${n} dias` : "Qualquer atraso"}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setSoPrimeira((v) => !v)}
            aria-pressed={soPrimeira}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              soPrimeira
                ? "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300"
                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
            }`}
            title="Só clientes com venda em que a 1ª parcela venceu sem nada pago (pagamento parcial conta como pago; acordo ativo não entra)"
          >
            1ª parcela não paga
          </button>
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className={selectCls}>
            {ORDENS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.rotulo}
              </option>
            ))}
          </select>
          <select value={quantos} onChange={(e) => setQuantos(Number(e.target.value))} className={selectCls}>
            {(recentes ? QUANTIDADES_RECENTES : QUANTIDADES).map((q) => (
              <option key={q} value={q}>
                {q > 0 ? `Top ${q}` : "Todos"}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void baixarPdf()}
            disabled={ranking.length === 0 || gerandoPdf}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            title="Baixa um PDF com a lista desta tela (filtros, ordem e Top)"
          >
            <FileText className="h-4 w-4" />
            {gerandoPdf ? "Gerando PDF…" : "Baixar PDF"}
          </button>
        </div>

        {ranking.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">
            Nenhum cliente com vencido nestes filtros.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-dark-border">
            {ranking.map((d, i) => {
              const cob = d.cobradorId ? nomePorId.get(d.cobradorId) : null;
              const ult = contatos[d.grupo.document];
              const quem = ult?.quemId ? nomePorId.get(ult.quemId)?.name : null;
              return (
                <li
                  key={d.grupo.document}
                  className="flex flex-col gap-2 p-3 hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary lg:flex-row lg:items-center lg:gap-4"
                >
                  {/* Posicao + cliente */}
                  <button
                    type="button"
                    onClick={() => setFicha(d.grupo)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    title="Abrir a Ficha do cliente"
                  >
                    <span className="mt-0.5 w-7 flex-shrink-0 text-right text-sm font-bold tabular-nums text-gray-400">
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-gray-900 dark:text-dark-text">
                        {d.grupo.client}
                      </span>
                      <span className="block truncate text-xs text-gray-500">
                        {d.loja ? rotuloLoja(d.loja) : "Sem loja"} ·{" "}
                        <span className={d.dias > 90 ? "font-medium text-red-600" : ""}>
                          {d.dias} {d.dias === 1 ? "dia" : "dias"} de atraso
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        {d.primeiraNaoPaga && (
                          <span
                            className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700"
                            title="Venda em que a 1ª parcela venceu sem nada pago"
                          >
                            1ª parcela não paga
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CHIP_CHANCE[d.chance.faixa]}`}
                          title={`Chance de recuperação ${d.chance.nota}/100: ${d.chance.motivos.join(", ")}. Valor provável: ${formatCurrency(d.provavel)}.`}
                        >
                          Chance {FAIXA_CHANCE_LABEL[d.chance.faixa].toLowerCase()}
                        </span>
                        {pedidoGestor.has(d.grupo.document) && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700"
                            title="Agendamento do gestor em aberto: sai quando o cobrador registrar o atendimento"
                          >
                            <CalendarClock className="h-3 w-3" />
                            Pedido p/ {dataBr(pedidoGestor.get(d.grupo.document)!)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>

                  {/* Valores */}
                  <div className="flex items-baseline gap-4 pl-10 lg:w-72 lg:justify-end lg:pl-0">
                    <div className="text-right">
                      <SaldoAberto saldo={{ vencido: d.vencido, aVencer: d.aVencer }} variante="linhas" />
                    </div>
                    <div className="text-right">
                      <div
                        className="whitespace-nowrap text-sm font-bold tabular-nums text-gray-900 dark:text-dark-text"
                        title={
                          d.encargo > 0.009
                            ? `Vencido ${formatCurrency(d.vencido)} + multa e juros ${formatCurrency(d.encargo)} (até hoje)`
                            : "Sem multa e juros cadastrados"
                        }
                      >
                        {formatCurrency(d.atualizado)}
                      </div>
                      <div className="text-[11px] text-gray-500">atualizado</div>
                    </div>
                  </div>

                  {/* Cobrador + ultimo contato */}
                  <div className="min-w-0 pl-10 text-xs lg:w-56 lg:pl-0">
                    {cob ? (
                      <div className="truncate text-gray-700 dark:text-dark-text">
                        {cob.name}{" "}
                        <span className="text-gray-400">· {USER_TYPE_LABELS[cob.type] ?? ""}</span>
                      </div>
                    ) : (
                      <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">
                        Sem cobrador
                      </span>
                    )}
                    <div className="truncate text-gray-500">
                      {ult === undefined
                        ? "…"
                        : ult
                          ? `${dataBr(ult.data)} · ${ult.resultado}${quem ? ` · ${quem}` : ""}`
                          : "Nenhum contato registrado"}
                    </div>
                  </div>

                  {/* Acoes */}
                  <div className="flex items-center gap-2 pl-10 lg:pl-0">
                    {d.telefone && (
                      <>
                        <a
                          href={`tel:${d.telefone.replace(/\D/g, "")}`}
                          className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"
                          title={`Ligar: ${d.telefone}`}
                          aria-label="Ligar"
                        >
                          <Phone className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => abrirWhatsApp(d.telefone)}
                          className="rounded-lg border border-gray-200 p-1.5 text-green-600 hover:bg-green-50"
                          title={`WhatsApp: ${d.telefone}`}
                          aria-label="WhatsApp"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setEncaminhar(d)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                      title="Pedir prioridade ao cobrador (com recado) ou trocar o cobrador"
                    >
                      <Send className="h-4 w-4" />
                      Encaminhar
                    </button>
                    <button
                      type="button"
                      onClick={() => setFicha(d.grupo)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
                      title="Abrir a Ficha para atender (o cliente continua com o cobrador)"
                    >
                      <PhoneCall className="h-4 w-4" />
                      Atender
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {aviso && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">
          {aviso}
        </div>
      )}

      {encaminhar && (
        <EncaminharClienteModal
          cliente={encaminhar.grupo}
          cobradorAtual={encaminhar.cobradorId ? nomePorId.get(encaminhar.cobradorId) ?? null : null}
          onClose={() => setEncaminhar(null)}
          onFeito={(msg) => {
            setEncaminhar(null);
            setAviso(msg);
            window.setTimeout(() => setAviso(null), 5000);
          }}
        />
      )}

      {ficha && (
        <ClientDetailModal
          clientGroup={ficha}
          userType="manager"
          onClose={() => {
            setFicha(null);
            // contato registrado na Ficha aparece na linha
            setContatos((c) => {
              const n = { ...c };
              delete n[ficha.document];
              return n;
            });
            setVersaoContatos((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};

export default MaioresDevedores;
