import React, { useEffect, useState } from "react";
import { Scale } from "lucide-react";
import PedidosCobradores, { TipoPedido } from "./PedidosCobradores";
import CasosGestor from "./CasosGestor";
import PainelCheques from "./PainelCheques";
import PainelAppSistemaLoja from "./PainelAppSistemaLoja";
import PainelDescontos from "./PainelDescontos";

// Aba "Correções" do gestor: pedidos dos cobradores (crédito de pago na loja,
// estorno e desconto -- uma caixa de entrada desde 02/12, antes tres
// subabas), clientes reincidentes (item 83), App × Sistema da loja
// (divergências do item 89 + acordos novos, juntas em 02/12) e clientes em
// condição de cheque (item 87). Descontos (03/12): todo desconto do mês
// com quem deu, para os gestores conferirem.
// Cada um carrega só quando aparece.

type Visao = "pedidos" | "reincidentes" | "sistema" | "cheques" | "concedidos";

const VISOES: { key: Visao; label: string }[] = [
  { key: "pedidos", label: "Pedidos dos cobradores" },
  { key: "reincidentes", label: "Reincidentes" },
  { key: "sistema", label: "App × Sistema da loja" },
  { key: "cheques", label: "Cheques" },
  { key: "concedidos", label: "Descontos" },
];

/** Divergências e Acordos novos (nomes antigos) -> App × Sistema da loja. */
const SISTEMA_ANTIGO: Record<string, "cancelamento" | "acordo"> = {
  divergencias: "cancelamento",
  acordos: "acordo",
};

/** Nomes antigos das subabas (links e avisos ainda mandam) -> tipo do pedido. */
const TIPO_ANTIGO: Record<string, TipoPedido> = {
  loja: "credito",
  correcoes: "estorno",
  descontos: "desconto",
};

const AbaPedidosGestor: React.FC = () => {
  // A Conferência de recebimentos abre direto nos créditos (link do pedido em
  // análise): le e apaga a aba pedida.
  const [pedida] = useState<string | null>(() => {
    try {
      const v = localStorage.getItem("correcoesVisao");
      localStorage.removeItem("correcoesVisao");
      return v;
    } catch {
      return null;
    }
  });
  const [visao, setVisao] = useState<Visao>(() =>
    pedida === "reincidentes" ||
    pedida === "cheques" ||
    pedida === "sistema" ||
    pedida === "concedidos"
      ? pedida
      : pedida && pedida in SISTEMA_ANTIGO
        ? "sistema"
        : "pedidos",
  );
  // Subabas ja abertas ficam montadas e so escondidas (26/11): trocar de
  // subaba nao refaz a busca nem mostra "carregando" de novo. Cada uma ainda
  // so carrega quando aparece pela primeira vez.
  const [visitadas, setVisitadas] = useState<Set<Visao>>(
    () => new Set([visao]),
  );
  const abrir = (v: Visao) => {
    setVisao(v);
    setVisitadas((s) => (s.has(v) ? s : new Set(s).add(v)));
  };
  // Aviso do sino "acordos sem envio" com a aba ja aberta: troca a subaba.
  useEffect(() => {
    const ouvir = (e: Event) => {
      const v = (e as CustomEvent<{ destino?: { correcoes?: string } }>).detail
        ?.destino?.correcoes;
      if (!v) return;
      abrir(
        v in TIPO_ANTIGO ? "pedidos" : v in SISTEMA_ANTIGO ? "sistema" : (v as Visao),
      );
    };
    window.addEventListener("notificationClick", ouvir);
    return () => window.removeEventListener("notificationClick", ouvir);
  }, []);
  const PAINEIS: Record<Visao, React.ReactNode> = {
    pedidos: <PedidosCobradores tipoInicial={pedida ? TIPO_ANTIGO[pedida] : undefined} />,
    reincidentes: <CasosGestor />,
    cheques: <PainelCheques />,
    concedidos: <PainelDescontos />,
    sistema: (
      <PainelAppSistemaLoja tipoInicial={pedida ? SISTEMA_ANTIGO[pedida] : undefined} />
    ),
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
      <div
        role="tablist"
        className="inline-flex flex-wrap gap-0.5 rounded-lg bg-gray-100 dark:bg-dark-bg p-0.5"
      >
        {VISOES.map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={visao === v.key}
            onClick={() => abrir(v.key)}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold transition-all touch-manipulation ${
              visao === v.key
                ? "bg-white dark:bg-dark-bg-secondary text-blue-600 dark:text-blue-400 shadow-sm"
                : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>
        {/* Atalho: a conferencia do mes (Cobradores > Conferência) mostra o
            dinheiro baixado x registrado e o pedido de cada cliente. */}
        <button
          type="button"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("notificationClick", {
                detail: {
                  destino: {
                    aba: "collectors-summary",
                    cobradores: "conferencia",
                  },
                },
              }),
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
        >
          <Scale className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          Conferência de recebimentos
        </button>
      </div>
      {VISOES.filter((v) => visitadas.has(v.key)).map((v) => (
        <div key={v.key} className={visao === v.key ? "" : "hidden"}>
          {PAINEIS[v.key]}
        </div>
      ))}
    </div>
  );
};

export default AbaPedidosGestor;
