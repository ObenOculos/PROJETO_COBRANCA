import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BadgePercent, Loader2, Lock } from "lucide-react";
import Pagination from "../common/Pagination";
import { CampoBusca, SeletorMes } from "../common/KitListaGestor";
import { documentoCombina } from "../../filters/documento";
import {
  mesAtualStr,
  pilulaFiltro,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency } from "../../utils/formatters";
import { supabase } from "../../lib/supabase";

// Correções › Descontos (2026-12-03): todo desconto dado no Receber pagamento
// no mes, com quem deu. Os gestores conferem uns aos outros; desconto do
// gestor pede a senha dele desde 03/12 (confirmar_senha). "Quem registrou"
// (sale_payments.registrado_por_id) so existe a partir de 03/12: antes, o
// desconto aparece pelo cobrador em nome de quem foi lancado.

type Origem = "gestor" | "pedido" | "cobrador";

const ORIGEM_LABEL: Record<Origem, string> = {
  gestor: "Dado por gestor",
  pedido: "Liberado por pedido",
  cobrador: "Dado pelo cobrador",
};

interface LinhaDesconto {
  id: string;
  client_document: string;
  client_name: string | null;
  payment_amount: number;
  discount_amount: number;
  payment_date: string | null;
  created_at: string;
  collector_id: string | null;
  collector_name: string | null;
  registrado_por_id: string | null;
  pedido_desconto_id: string | null;
  notes: string | null;
  store_name: string | null;
}

const dataBR = (iso: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "";

/** Primeiro dia do mes seguinte (YYYY-MM-DD), para filtrar coluna date. */
const inicioDoMesSeguinte = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return m === 12
    ? `${y + 1}-01-01`
    : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

const PainelDescontos: React.FC = () => {
  const { users } = useCollection();
  const [mes, setMes] = useState(mesAtualStr);
  const [linhas, setLinhas] = useState<LinhaDesconto[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [origem, setOrigem] = useState<Origem | "">("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);

  const usuarioPorId = useMemo(
    () => new Map(users.map((u) => [u.id, u])),
    [users],
  );

  const carregar = useCallback(async () => {
    setErro(null);
    setLinhas(null);
    const { data, error } = await supabase
      .from("sale_payments")
      .select(
        "id, client_document, client_name, payment_amount, discount_amount, payment_date, created_at, collector_id, collector_name, registrado_por_id, pedido_desconto_id, notes, store_name",
      )
      .gt("discount_amount", 0)
      .is("estorno_de", null)
      .gte("payment_date", `${mes}-01`)
      .lt("payment_date", inicioDoMesSeguinte(mes))
      .order("payment_date", { ascending: false })
      .order("id")
      .limit(1000);
    if (error) {
      console.error("Erro ao carregar descontos:", error);
      setErro("Não foi possível carregar os descontos.");
      setLinhas([]);
      return;
    }
    setLinhas((data ?? []) as unknown as LinhaDesconto[]);
  }, [mes]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const origemDe = useCallback(
    (l: LinhaDesconto): Origem => {
      if (l.pedido_desconto_id) return "pedido";
      const quem = l.registrado_por_id
        ? usuarioPorId.get(l.registrado_por_id)
        : undefined;
      if (quem?.type === "manager") return "gestor";
      return "cobrador";
    },
    [usuarioPorId],
  );

  const casaBusca = useCallback(
    (l: LinhaDesconto) => {
      const t = busca.trim().toLowerCase();
      return (
        !t ||
        (l.client_name ?? "").toLowerCase().includes(t) ||
        documentoCombina(l.client_document, busca)
      );
    },
    [busca],
  );

  const todas = useMemo(() => linhas ?? [], [linhas]);
  const resumo = useMemo(() => {
    const r: Record<Origem, { qtd: number; valor: number }> = {
      gestor: { qtd: 0, valor: 0 },
      pedido: { qtd: 0, valor: 0 },
      cobrador: { qtd: 0, valor: 0 },
    };
    todas.forEach((l) => {
      const o = r[origemDe(l)];
      o.qtd += 1;
      o.valor += Number(l.discount_amount) || 0;
    });
    return r;
  }, [todas, origemDe]);
  const totalValor =
    resumo.gestor.valor + resumo.pedido.valor + resumo.cobrador.valor;

  const lista = useMemo(
    () =>
      todas.filter(
        (l) => casaBusca(l) && (!origem || origemDe(l) === origem),
      ),
    [todas, casaBusca, origem, origemDe],
  );
  useEffect(() => setPagina(1), [busca, origem, mes]);
  const paginaItens = lista.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );

  const ficha = useFichaCliente({ incluirQuitados: true });

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
            <BadgePercent className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-indigo-600 flex-shrink-0" />
            Descontos concedidos
          </h2>
          <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
            Todo desconto dado no Receber pagamento, com quem deu. Desconto
            do gestor pede a senha dele.
          </p>
        </div>
        <SeletorMes mes={mes} onChange={setMes} />
      </div>

      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      {linhas === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          {/* Total do mes + quem deu (barra dividida por origem). */}
          <div className="rounded-xl border border-gray-200 dark:border-dark-border p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                {formatCurrency(totalValor)}
              </span>
              <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
                {todas.length} {todas.length === 1 ? "desconto" : "descontos"}
              </span>
            </div>
            {totalValor > 0 && (
              <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-dark-bg">
                <div
                  className="bg-indigo-600"
                  style={{ width: `${(resumo.gestor.valor / totalValor) * 100}%` }}
                />
                <div
                  className="bg-teal-500"
                  style={{ width: `${(resumo.pedido.valor / totalValor) * 100}%` }}
                />
                <div
                  className="bg-amber-400"
                  style={{ width: `${(resumo.cobrador.valor / totalValor) * 100}%` }}
                />
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                className={pilulaFiltro(!origem)}
                onClick={() => setOrigem("")}
              >
                Todos
              </button>
              {(["gestor", "pedido", "cobrador"] as Origem[]).map((o) => (
                <button
                  key={o}
                  className={pilulaFiltro(origem === o)}
                  onClick={() => setOrigem(origem === o ? "" : o)}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      o === "gestor"
                        ? "bg-indigo-600"
                        : o === "pedido"
                          ? "bg-teal-500"
                          : "bg-amber-400"
                    }`}
                  />
                  {ORIGEM_LABEL[o]}
                  <span className="opacity-70 tabular-nums">
                    {formatCurrency(resumo[o].valor)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <section className="space-y-2">
            {todas.length > 0 && (
              <CampoBusca valor={busca} onChange={setBusca} />
            )}
            {ficha.falhou && (
              <div className="text-xs text-amber-700 dark:text-amber-400">
                Não foi possível abrir a ficha deste cliente.
              </div>
            )}
            {lista.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                {todas.length === 0
                  ? "Nenhum desconto neste mês."
                  : "Nenhum desconto com estes filtros."}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                {paginaItens.map((l) => {
                  const o = origemDe(l);
                  const quem = l.registrado_por_id
                    ? usuarioPorId.get(l.registrado_por_id)?.name
                    : undefined;
                  const desconto = Number(l.discount_amount) || 0;
                  const pago = Number(l.payment_amount) || 0;
                  const pct =
                    desconto + pago > 0
                      ? (desconto / (desconto + pago)) * 100
                      : 0;
                  const emNomeDe =
                    l.collector_id && l.collector_id !== l.registrado_por_id
                      ? l.collector_name
                      : null;
                  return (
                    <div
                      key={l.id}
                      className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm">
                          <button
                            onClick={() => ficha.abrir(l.client_document)}
                            title="Abrir a ficha do cliente"
                            className="text-left font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            {l.client_name ?? l.client_document}
                          </button>
                          {ficha.pendente === l.client_document && (
                            <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
                          )}{" "}
                          <span className="text-xs font-normal text-gray-400">
                            {dataBR(l.payment_date)}
                            {l.store_name ? ` · ${l.store_name}` : ""}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                              o === "gestor"
                                ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
                                : o === "pedido"
                                  ? "bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                                  : "bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                            }`}
                          >
                            {o === "gestor" && <Lock className="h-3 w-3" />}
                            {o === "gestor"
                              ? (quem ?? "Gestor")
                              : ORIGEM_LABEL[o]}
                          </span>
                          {emNomeDe && <span>em nome de {emNomeDe}</span>}
                          {!emNomeDe && o !== "gestor" && l.collector_name && (
                            <span>{l.collector_name}</span>
                          )}
                          {!l.registrado_por_id && !l.pedido_desconto_id && (
                            <span
                              className="text-gray-400"
                              title="Antes de 03/12 o app não gravava quem registrou: se foi o gestor pelo Lançar como, aparece aqui como do cobrador."
                            >
                              · quem lançou não gravado
                            </span>
                          )}
                        </div>
                        {l.notes?.trim() && (
                          <p className="text-xs italic text-gray-500 dark:text-dark-text-secondary">
                            “{l.notes.trim()}”
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-left sm:text-right">
                        <div className="text-base font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                          − {formatCurrency(desconto)}
                          <span className="ml-1 text-xs font-medium text-gray-500">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="text-xs tabular-nums text-gray-500 dark:text-dark-text-secondary">
                          pagou {formatCurrency(pago)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <Pagination
              page={pagina}
              total={lista.length}
              perPage={POR_PAGINA}
              onChange={setPagina}
            />
          </section>
        </>
      )}

      {ficha.ficha}
    </div>
  );
};

export default PainelDescontos;
