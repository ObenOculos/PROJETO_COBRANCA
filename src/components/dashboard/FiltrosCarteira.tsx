import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X } from "lucide-react";
import InfoDica from "../common/InfoDica";
import CampoData from "../common/CampoData";

// Filtros da Carteira completa do cobrador (17/12): uma linha de abas pelo
// que fazer (Para hoje, Agendados, Sem atendimento, Atendidos), recortes
// raros em "Mais" e a faixa de atraso num menu no canto. Cor so no atraso,
// onde vermelho/ambar querem dizer gravidade.

export type QuandoAgendadoFiltro =
  | "todos"
  | "hoje"
  | "amanha"
  | "semana"
  | "depois"
  | "intervalo";

export interface ContagemSituacao {
  todos: number;
  paraHoje: number;
  agendados: number;
  semAtendimento: number;
  atendidos: number;
  atendidosHoje: number;
  atendidosSemana: number;
  quitados: number;
  pagouNaLoja: number;
}

const FAIXAS: { key: string; label: string; cor: string; texto: string }[] = [
  {
    key: "critical",
    label: "Crítico +90d",
    cor: "bg-red-500",
    texto: "text-red-700 dark:text-red-400",
  },
  {
    key: "high",
    label: "60-90d",
    cor: "bg-orange-500",
    texto: "text-orange-700 dark:text-orange-400",
  },
  {
    key: "medium",
    label: "30-60d",
    cor: "bg-amber-500",
    texto: "text-amber-700 dark:text-amber-400",
  },
  {
    key: "low",
    label: "Até 30d",
    cor: "bg-yellow-400",
    texto: "text-yellow-700 dark:text-yellow-400",
  },
  {
    key: "emDia",
    label: "Em dia",
    cor: "bg-green-500",
    texto: "text-green-700 dark:text-green-400",
  },
];

/** Menu suspenso em portal (fixo na tela): nao e cortado pela linha que
 * rola no celular nem pelo card com overflow escondido. */
const Menu: React.FC<{
  aberto: boolean;
  onFechar: () => void;
  ancora: React.RefObject<HTMLElement>;
  alinhar?: "esquerda" | "direita";
  children: React.ReactNode;
}> = ({ aberto, onFechar, ancora, alinhar = "esquerda", children }) => {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!aberto || !ancora.current) return;
    const r = ancora.current.getBoundingClientRect();
    const largura = 224;
    const left =
      alinhar === "direita"
        ? Math.max(8, r.right - largura)
        : Math.min(r.left, window.innerWidth - largura - 8);
    setPos({ top: r.bottom + 4, left: Math.max(8, left) });
  }, [aberto, ancora, alinhar]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => {
      const alvo = e.target as Node;
      if (caixa.current?.contains(alvo) || ancora.current?.contains(alvo))
        return;
      onFechar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    const rolar = () => onFechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("touchstart", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", rolar, true);
    window.addEventListener("resize", rolar);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("touchstart", fora);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", rolar, true);
      window.removeEventListener("resize", rolar);
    };
  }, [aberto, onFechar, ancora]);
  if (!aberto || !pos) return null;
  return createPortal(
    <div
      ref={caixa}
      role="menu"
      style={{ top: pos.top, left: pos.left }}
      className="fixed z-[90] w-56 rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-lg dark:border-dark-border dark:bg-dark-bg-secondary"
    >
      {children}
    </div>,
    document.body,
  );
};

const ItemMenu: React.FC<{
  ativo: boolean;
  onClick: () => void;
  cor?: string;
  label: string;
  count: number;
}> = ({ ativo, onClick, cor, label, count }) => (
  <button
    type="button"
    role="menuitemradio"
    aria-checked={ativo}
    onClick={onClick}
    className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-dark-bg ${
      ativo
        ? "font-semibold text-indigo-700 dark:text-indigo-300"
        : "text-gray-700 dark:text-dark-text"
    }`}
  >
    {cor ? (
      <span className={`h-2 w-2 shrink-0 rounded-full ${cor}`} />
    ) : (
      <span className="h-2 w-2 shrink-0" />
    )}
    <span className="flex-1 truncate">{label}</span>
    <span className="tabular-nums text-xs text-gray-500 dark:text-dark-text-secondary">
      {count}
    </span>
    <Check className={`h-3.5 w-3.5 ${ativo ? "" : "invisible"}`} />
  </button>
);

/** Linha de pilulas pequenas embaixo de uma aba (Hoje / Amanha...). */
const CLASSE_DATA =
  "px-2 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-700 dark:text-dark-text";

const SubFiltro: React.FC<{
  /** `sempre`: clicavel mesmo com 0 (ex.: Intervalo, que muda ao escolher). */
  itens: { key: string; label: string; count: number; sempre?: boolean }[];
  valor: string;
  onChange: (key: string) => void;
}> = ({ itens, valor, onChange }) => (
  <div className="-mx-4 flex flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap px-4 pt-2 text-xs [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
    {itens.map((i) => {
      const ativo = valor === i.key;
      const vazio = i.count === 0 && !ativo && !i.sempre;
      return (
        <button
          key={i.key}
          type="button"
          disabled={vazio}
          aria-pressed={ativo}
          onClick={() => onChange(i.key)}
          className={`shrink-0 rounded-full px-2.5 py-0.5 font-medium transition-colors ${
            ativo
              ? "bg-indigo-600 text-white"
              : vazio
                ? "cursor-default text-gray-400 dark:text-dark-text-secondary"
                : "bg-gray-100 text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-dark-bg dark:text-dark-text"
          }`}
        >
          {i.label} <strong className="tabular-nums">{i.count}</strong>
        </button>
      );
    })}
  </div>
);

const FiltrosCarteira: React.FC<{
  situacao: string;
  onSituacao: (s: string) => void;
  contagem: ContagemSituacao;
  semContatoDias: number;
  faixa: string;
  onFaixa: (f: string) => void;
  contagemFaixa: Map<string, number>;
  quandoAgendado: QuandoAgendadoFiltro;
  onQuandoAgendado: (q: QuandoAgendadoFiltro) => void;
  resumoAgendados: {
    hoje: number;
    amanha: number;
    semana: number;
    depois: number;
  };
  dica: React.ReactNode;
  /** "Intervalo especifico" dos agendados: datas e quantos caem nele. */
  intervaloAgendado: { de: string; ate: string; count: number };
  onIntervaloAgendado: (i: { de: string; ate: string }) => void;
  hoje: string;
}> = ({
  situacao,
  onSituacao,
  contagem,
  semContatoDias,
  faixa,
  onFaixa,
  contagemFaixa,
  quandoAgendado,
  onQuandoAgendado,
  resumoAgendados,
  dica,
  intervaloAgendado,
  onIntervaloAgendado,
  hoje,
}) => {
  const [maisAberto, setMaisAberto] = useState(false);
  const [atrasoAberto, setAtrasoAberto] = useState(false);
  const refMais = useRef<HTMLButtonElement>(null);
  const refAtraso = useRef<HTMLButtonElement>(null);

  const ehAtendidos =
    situacao === "atendidos" ||
    situacao === "atendidosHoje" ||
    situacao === "atendidosSemana";
  const ehMais = situacao === "quitados" || situacao === "pagouNaLoja";

  const abas: { key: string; label: string; count: number; ativo: boolean }[] =
    [
      {
        key: "todos",
        label: "Todos",
        count: contagem.todos,
        ativo: situacao === "todos",
      },
      {
        key: "paraHoje",
        label: "Para hoje",
        count: contagem.paraHoje,
        ativo: situacao === "paraHoje",
      },
      {
        key: "agendados",
        label: "Agendados",
        count: contagem.agendados,
        ativo: situacao === "agendados",
      },
      {
        key: "semAtendimento",
        label: "Sem atendimento",
        count: contagem.semAtendimento,
        ativo: situacao === "semAtendimento",
      },
      {
        key: "atendidos",
        label: "Atendidos",
        count: contagem.atendidos,
        ativo: ehAtendidos,
      },
    ];
  const mais = [
    { key: "quitados", label: "Quitados", count: contagem.quitados },
    { key: "pagouNaLoja", label: "Pagou na loja", count: contagem.pagouNaLoja },
  ].filter((m) => m.count > 0 || m.key === situacao);
  const maisAtivo = mais.find((m) => m.key === situacao);
  const faixaAtiva = FAIXAS.find((f) => f.key === faixa);

  const aba = (
    key: string,
    label: React.ReactNode,
    count: number | null,
    ativo: boolean,
    onClick: () => void,
    ref?: React.Ref<HTMLButtonElement>,
  ) => (
    <button
      key={key}
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-sm font-semibold transition-colors ${
        ativo
          ? "border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300"
          : "border-transparent text-gray-500 hover:text-gray-800 dark:text-dark-text-secondary dark:hover:text-dark-text"
      }`}
    >
      {label}
      {count !== null && (
        <span
          className={`tabular-nums text-xs font-bold ${
            ativo
              ? "text-indigo-600 dark:text-indigo-300"
              : count === 0
                ? "text-gray-300 dark:text-gray-600"
                : "text-gray-400 dark:text-dark-text-secondary"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="hidden font-bold text-gray-900 dark:text-dark-text md:block">
          Carteira completa
        </h3>
        {situacao !== "pagouNaLoja" && (
          <div className="ml-auto flex items-center gap-1">
            <button
              ref={refAtraso}
              type="button"
              onClick={() => setAtrasoAberto((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={atrasoAberto}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                faixaAtiva
                  ? `border-current bg-white dark:bg-dark-bg ${faixaAtiva.texto}`
                  : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text-secondary"
              }`}
            >
              {faixaAtiva && (
                <span className={`h-2 w-2 rounded-full ${faixaAtiva.cor}`} />
              )}
              Atraso: {faixaAtiva ? faixaAtiva.label : "Todas"}
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {faixaAtiva && (
              <button
                type="button"
                onClick={() => onFaixa("todas")}
                aria-label="Tirar o filtro de atraso"
                className="rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-dark-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <Menu
              aberto={atrasoAberto}
              onFechar={() => setAtrasoAberto(false)}
              ancora={refAtraso}
              alinhar="direita"
            >
              <ItemMenu
                ativo={faixa === "todas"}
                label="Todas as faixas"
                count={contagem.todos}
                onClick={() => {
                  onFaixa("todas");
                  setAtrasoAberto(false);
                }}
              />
              {FAIXAS.map((f) => (
                <ItemMenu
                  key={f.key}
                  ativo={faixa === f.key}
                  cor={f.cor}
                  label={f.label}
                  count={contagemFaixa.get(f.key) ?? 0}
                  onClick={() => {
                    onFaixa(f.key);
                    setAtrasoAberto(false);
                  }}
                />
              ))}
            </Menu>
          </div>
        )}
      </div>

      <div className="mt-1 flex items-end gap-1 border-b border-gray-200 dark:border-dark-border">
        <div className="-mx-4 flex min-w-0 flex-1 flex-nowrap items-end overflow-x-auto whitespace-nowrap px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          {abas.map((a) =>
            aba(a.key, a.label, a.count, a.ativo, () => onSituacao(a.key)),
          )}
          {mais.length > 0 &&
            aba(
              "mais",
              <>
                {maisAtivo ? maisAtivo.label : "Mais"}
                <ChevronDown className="h-3.5 w-3.5" />
              </>,
              maisAtivo ? maisAtivo.count : null,
              ehMais,
              () => setMaisAberto((v) => !v),
              refMais,
            )}
        </div>
        <span className="mb-2 shrink-0">
          <InfoDica>{dica}</InfoDica>
        </span>
        <Menu
          aberto={maisAberto}
          onFechar={() => setMaisAberto(false)}
          ancora={refMais}
        >
          {mais.map((m) => (
            <ItemMenu
              key={m.key}
              ativo={situacao === m.key}
              label={m.label}
              count={m.count}
              onClick={() => {
                onSituacao(m.key);
                setMaisAberto(false);
              }}
            />
          ))}
        </Menu>
      </div>

      {situacao === "agendados" && (
        <SubFiltro
          valor={quandoAgendado}
          onChange={(k) =>
            onQuandoAgendado(
              k === quandoAgendado ? "todos" : (k as QuandoAgendadoFiltro),
            )
          }
          itens={[
            { key: "hoje", label: "Hoje", count: resumoAgendados.hoje },
            { key: "amanha", label: "Amanhã", count: resumoAgendados.amanha },
            {
              key: "semana",
              label: "Próximos 7 dias",
              count: resumoAgendados.semana,
            },
            { key: "depois", label: "Depois", count: resumoAgendados.depois },
            {
              key: "intervalo",
              label: "Intervalo específico",
              count: intervaloAgendado.count,
              sempre: true,
            },
          ]}
        />
      )}
      {situacao === "agendados" && quandoAgendado === "intervalo" && (
        <div className="flex flex-wrap items-center gap-2 pt-2 text-xs text-gray-500 dark:text-dark-text-secondary">
          <label className="flex items-center gap-1.5">
            De
            <CampoData
              valor={intervaloAgendado.de}
              min={hoje}
              ariaLabel="Agendados a partir de"
              onAplicar={(v) =>
                onIntervaloAgendado({
                  de: v,
                  ate: intervaloAgendado.ate < v ? v : intervaloAgendado.ate,
                })
              }
              className={CLASSE_DATA}
            />
          </label>
          <label className="flex items-center gap-1.5">
            Até
            <CampoData
              valor={intervaloAgendado.ate}
              min={intervaloAgendado.de}
              ariaLabel="Agendados até"
              onAplicar={(v) =>
                onIntervaloAgendado({ de: intervaloAgendado.de, ate: v })
              }
              className={CLASSE_DATA}
            />
          </label>
        </div>
      )}
      {ehAtendidos && (
        <SubFiltro
          valor={situacao}
          onChange={(k) => onSituacao(k === situacao ? "atendidos" : k)}
          itens={[
            {
              key: "atendidosHoje",
              label: "Hoje",
              count: contagem.atendidosHoje,
            },
            {
              key: "atendidosSemana",
              label: `Há 1 a ${semContatoDias} dias`,
              count: contagem.atendidosSemana,
            },
          ]}
        />
      )}
    </div>
  );
};

export default FiltrosCarteira;
