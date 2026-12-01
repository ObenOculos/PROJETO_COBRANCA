import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { todayLocalStr } from "../../config/visitStatus";
import { formatDate } from "../../utils/formatters";

// Seletor de data proprio (01/12): o calendario nativo do navegador destoava
// do resto da tela. Datas sempre YYYY-MM-DD no fuso local (CLAUDE.md).
// Computador: calendario flutuante junto do botao. Celular: folha que sobe
// de baixo. Fica num portal (fixed) para nao ser cortado pela rolagem do
// modal.

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const LARGURA = 304;

const SeletorData: React.FC<{
  valor: string;
  onChange: (v: string) => void;
  min?: string;
  /** Datas marcadas com um ponto (ex.: as parcelas do acordo). */
  destaques?: string[];
  /** Titulo do calendario (ex.: "1ª parcela"). */
  titulo?: string;
  ariaLabel?: string;
  className?: string;
}> = ({ valor, onChange, min, destaques, titulo, ariaLabel, className }) => {
  const hoje = todayLocalStr();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(() => {
    const [y, m] = (valor || hoje).split("-").map(Number);
    return { y, m: m - 1 };
  });
  const botaoRef = useRef<HTMLButtonElement | null>(null);
  const painelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const celular = typeof window !== "undefined" && window.innerWidth < 640;

  const abrir = () => {
    const [y, m] = (valor || hoje).split("-").map(Number);
    setMes({ y, m: m - 1 });
    setAberto(true);
  };

  // Posicao no computador: embaixo do botao, alinhado a direita; sem espaco
  // embaixo, abre em cima.
  useLayoutEffect(() => {
    if (!aberto || celular || !botaoRef.current) return;
    const r = botaoRef.current.getBoundingClientRect();
    const altura = painelRef.current?.offsetHeight ?? 360;
    const left = Math.min(
      Math.max(8, r.right - LARGURA),
      window.innerWidth - LARGURA - 8,
    );
    const embaixo = r.bottom + 8;
    const top =
      embaixo + altura > window.innerHeight - 8
        ? Math.max(8, r.top - altura - 8)
        : embaixo;
    setPos({ top, left });
  }, [aberto, celular, mes]);

  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAberto(false);
      }
    };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [aberto]);

  const marcados = useMemo(() => new Set(destaques ?? []), [destaques]);

  const dias = useMemo(() => {
    const inicio = new Date(mes.y, mes.m, 1).getDay();
    const total = new Date(mes.y, mes.m + 1, 0).getDate();
    const lista: (string | null)[] = Array.from({ length: inicio }, () => null);
    for (let d = 1; d <= total; d++) lista.push(ymd(mes.y, mes.m, d));
    while (lista.length % 7 !== 0) lista.push(null);
    return lista;
  }, [mes]);

  const mudarMes = (delta: number) =>
    setMes(({ y, m }) => {
      const n = m + delta;
      return { y: y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 };
    });
  const mesAnteriorBloqueado =
    !!min && ymd(mes.y, mes.m, 1) <= min.slice(0, 8) + "01";

  const escolher = (d: string) => {
    onChange(d);
    setAberto(false);
  };

  const painel = (
    <div
      ref={painelRef}
      role="dialog"
      aria-label={titulo ?? "Escolher data"}
      onClick={(e) => e.stopPropagation()}
      className={
        celular
          ? "fixed inset-x-0 bottom-0 z-[131] rounded-t-2xl bg-white dark:bg-dark-bg-secondary px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          : "fixed z-[131] rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary p-3 shadow-2xl"
      }
      style={celular ? undefined : { width: LARGURA, top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
    >
      {celular && (
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-gray-300 dark:bg-dark-border" />
      )}
      {titulo && (
        <div className="mb-1 text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
          {titulo}
        </div>
      )}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => mudarMes(-1)}
          disabled={mesAnteriorBloqueado}
          aria-label="Mês anterior"
          className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 disabled:opacity-30 dark:text-dark-text-secondary dark:hover:bg-dark-bg"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-base font-semibold text-gray-900 dark:text-dark-text">
          {MESES[mes.m]} <span className="text-gray-400">{mes.y}</span>
        </div>
        <button
          type="button"
          onClick={() => mudarMes(1)}
          aria-label="Próximo mês"
          className="flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 dark:text-dark-text-secondary dark:hover:bg-dark-bg"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-[11px] font-semibold text-gray-400">
        {SEMANA.map((s, i) => (
          <div key={i} className="py-1">
            {s}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {dias.map((d, i) => {
          if (!d) return <div key={i} />;
          const bloqueado = !!min && d < min;
          const escolhido = d === valor;
          const ehHoje = d === hoje;
          return (
            <div key={d} className="flex justify-center">
              <button
                type="button"
                disabled={bloqueado}
                onClick={() => escolher(d)}
                aria-label={formatDate(d)}
                aria-pressed={escolhido}
                className={`relative flex h-10 w-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors ${
                  escolhido
                    ? "bg-indigo-600 font-bold text-white shadow-sm"
                    : bloqueado
                      ? "text-gray-300 dark:text-gray-600"
                      : "text-gray-800 hover:bg-indigo-50 dark:text-dark-text dark:hover:bg-dark-bg"
                } ${ehHoje && !escolhido ? "ring-1 ring-inset ring-indigo-300 font-semibold" : ""}`}
              >
                {Number(d.slice(8))}
                {marcados.has(d) && !escolhido && (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-amber-500" />
                )}
              </button>
            </div>
          );
        })}
      </div>
      {(destaques?.length ?? 0) > 0 && (
        <div className="mt-2 flex items-center gap-1.5 border-t border-gray-100 dark:border-dark-border pt-2 text-[11px] text-gray-500 dark:text-dark-text-secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Datas das parcelas
        </div>
      )}
    </div>
  );

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        onClick={abrir}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        className={
          className ??
          "inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg-secondary px-3 py-2 text-base font-semibold tabular-nums text-gray-900 dark:text-dark-text hover:border-indigo-300"
        }
      >
        {valor ? formatDate(valor) : "Escolher"}
        <Pencil className="h-3.5 w-3.5 text-gray-400" />
      </button>
      {aberto &&
        createPortal(
          <>
            <div
              className={`fixed inset-0 z-[130] ${celular ? "bg-black/40" : ""}`}
              onClick={() => setAberto(false)}
            />
            {painel}
          </>,
          document.body,
        )}
    </>
  );
};

export default SeletorData;
