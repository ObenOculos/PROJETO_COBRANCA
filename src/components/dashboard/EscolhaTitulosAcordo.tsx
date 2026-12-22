import React from "react";
import { Layers } from "lucide-react";
import { MarcaSelecao } from "../common/KitListaGestor";
import ListaRolavel from "../common/ListaRolavel";
import { SaldoAberto } from "../common/SaldoAberto";
import { nomeCurtoLoja } from "../../config/lojas";
import {
  lojasDosTitulos,
  TituloAberto,
  vendasDosTitulos,
} from "../../filters/acordoCalculo";
import { formatCurrency, formatDate } from "../../utils/formatters";

/**
 * Etapa 1 (Títulos) do Fazer acordo e da Simulação (22/12, usuario: a
 * simulacao tem a mesma etapa 1 do acordo). Escolhe a loja, a venda inteira
 * ou parcela por parcela.
 */
const EscolhaTitulosAcordo: React.FC<{
  lojas: ReturnType<typeof lojasDosTitulos>;
  loja: string;
  onTrocarLoja: (loja: string) => void;
  /** Titulos da loja escolhida e as vendas deles. */
  titulos: TituloAberto[];
  vendas: ReturnType<typeof vendasDosTitulos>;
  selecionados: Set<number>;
  onSelecionar: (ids: Set<number>) => void;
}> = ({
  lojas,
  loja,
  onTrocarLoja,
  titulos,
  vendas,
  selecionados,
  onSelecionar,
}) => {
  const toggleTitulo = (id: number) => {
    const n = new Set(selecionados);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    onSelecionar(n);
  };
  // Venda inteira: toda marcada -> desmarca; senao marca todas as dela.
  const toggleVenda = (daVenda: TituloAberto[]) => {
    const n = new Set(selecionados);
    const toda = daVenda.every((t) => n.has(t.collectionId));
    daVenda.forEach((t) =>
      toda ? n.delete(t.collectionId) : n.add(t.collectionId),
    );
    onSelecionar(n);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-gray-800 dark:text-dark-text">
          {vendas.length > 1
            ? `${vendas.length} vendas em aberto · ${titulos.length} parcelas`
            : `Parcelas em aberto (${titulos.length})`}
        </span>
        {titulos.length > 1 && (
          <button
            type="button"
            onClick={() =>
              onSelecionar(
                selecionados.size === titulos.length
                  ? new Set()
                  : new Set(titulos.map((t) => t.collectionId)),
              )
            }
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            {selecionados.size === titulos.length
              ? "Desmarcar todos"
              : "Marcar todos"}
          </button>
        )}
      </div>
      {lojas.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
            Este cliente deve em {lojas.length} lojas. O acordo é feito por
            loja, cada uma com o seu Pix.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {lojas.map((l) => (
              <button
                key={l.loja}
                type="button"
                onClick={() => onTrocarLoja(l.loja)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                  loja === l.loja
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white dark:bg-dark-bg-secondary border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:border-indigo-300"
                }`}
              >
                {l.loja ? nomeCurtoLoja(l.loja) : "Sem loja"} ·{" "}
                {formatCurrency(l.saldo)}
              </button>
            ))}
          </div>
        </div>
      )}
      {vendas.length > 1 && (
        <p className="flex items-start gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200">
          <Layers className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            O acordo pode ser de <strong>uma venda só</strong>: toque na venda
            para tirar ou pôr ela inteira.
          </span>
        </p>
      )}
      {/* Lista no padrao do Receber pagamento (03/12): altura fixa,
          linhas baixas, selecao em circulo. O saldo marcado fica no
          rodape ("N titulos · R$"). */}
      {titulos.length === 0 ? (
        <p className="rounded-xl border border-gray-200 p-3 text-sm text-gray-400 dark:border-dark-border">
          Este cliente não tem título em aberto.
        </p>
      ) : (
        <div className="border border-gray-200 dark:border-dark-border rounded-xl overflow-hidden">
          <ListaRolavel className="max-h-[38vh] md:max-h-[min(24rem,calc(90vh-20rem))]">
            {vendas.map((grupo) => {
              const nMarcadas = grupo.titulos.filter((t) =>
                selecionados.has(t.collectionId),
              ).length;
              const toda = nMarcadas === grupo.titulos.length;
              return (
                <React.Fragment key={grupo.saleNumber}>
                  {/* Cabecalho da venda (17/12): nome, quantas parcelas
                    e Vencido x A vencer; o circulo marca a venda
                    inteira. Fica preso no topo ao rolar. */}
                  <li
                    onClick={() => toggleVenda(grupo.titulos)}
                    className="sticky top-0 z-[1] flex cursor-pointer items-center gap-3 border-b border-t-2 border-b-gray-200 border-t-indigo-200 bg-indigo-50 px-3 py-2 first:border-t-0 dark:border-b-dark-border dark:border-t-indigo-800 dark:bg-indigo-950"
                  >
                    <MarcaSelecao
                      marcado={toda}
                      parcial={nMarcadas > 0 && !toda}
                      onChange={() => toggleVenda(grupo.titulos)}
                      titulo={
                        toda
                          ? "Tirar a venda do acordo"
                          : "Pôr a venda inteira no acordo"
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-gray-900 dark:text-dark-text">
                        {grupo.saleLabel}
                      </span>
                      <span className="block truncate text-xs text-gray-500 dark:text-dark-text-secondary">
                        {grupo.saleTipo ? `${grupo.saleTipo} · ` : ""}
                        {nMarcadas === grupo.titulos.length
                          ? `${grupo.titulos.length} ${grupo.titulos.length === 1 ? "parcela" : "parcelas"}`
                          : `${nMarcadas} de ${grupo.titulos.length} parcelas no acordo`}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <SaldoAberto saldo={grupo} variante="linhas" />
                    </span>
                  </li>
                  {grupo.titulos.map((t) => {
                    const marcado = selecionados.has(t.collectionId);
                    return (
                      <li
                        key={t.collectionId}
                        onClick={() => toggleTitulo(t.collectionId)}
                        className={`flex cursor-pointer items-center gap-3 border-b border-l-4 border-gray-100 border-l-indigo-100 py-2 pl-5 pr-3 text-sm last:border-b-0 transition-colors dark:border-dark-border dark:border-l-indigo-900 ${
                          marcado
                            ? "bg-indigo-50/60 dark:bg-indigo-900/20"
                            : "hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                        }`}
                      >
                        <MarcaSelecao
                          marcado={marcado}
                          onChange={() => toggleTitulo(t.collectionId)}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block ${t.vencido ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-dark-text"}`}
                          >
                            venc. {formatDate(t.vencimento)}
                            {!t.vencido && (
                              <span className="ml-1.5 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                                a vencer
                              </span>
                            )}
                          </span>
                          {/* 17/12: parcela da venda; antes "Título" +
                            id interno, que o cobrador nao acha no ERP. */}
                          {t.parcela && (
                            <span className="block truncate text-xs text-gray-400">
                              Parcela {t.parcela}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                          {formatCurrency(t.saldo)}
                        </span>
                      </li>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </ListaRolavel>
        </div>
      )}
    </div>
  );
};

export default EscolhaTitulosAcordo;
