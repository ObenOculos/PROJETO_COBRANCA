import React, { useState } from "react";
import { formatCurrency } from "../../utils/formatters";
import { BaixaCheque, Cheque, desvincularCheque, vincularCheque } from "./chequesApi";
import { dataBR, sugerirBaixas } from "./situacao";
import { APOIO, CAMPO, PERIGO, SECUNDARIO, TINTA, TOM } from "./estilo";

/** Baixa em cheque do Ciclone deste papel: ligar, desligar e o estado da divida. */
const LigacaoCiclone: React.FC<{
  cheque: Cheque;
  baixas: BaixaCheque[];
  gravando: boolean;
  gravar: (acao: () => Promise<unknown>) => Promise<void>;
}> = ({ cheque: c, baixas, gravando, gravar }) => {
  const [desligando, setDesligando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const ligada = baixas.find((b) => b.baixa === c.baixa_erp);
  const sugestoes = c.baixa_erp ? [] : sugerirBaixas(c, baixas);

  return (
    <div className="space-y-2 border-t border-gray-200 dark:border-dark-border pt-4">
      <h4 className={`text-sm font-semibold ${TINTA}`}>Baixa no Ciclone</h4>
      {c.baixa_erp ? (
        <>
          <p className={`text-sm ${TINTA}`}>
            {ligada
              ? `${dataBR(ligada.data_cheque)} · ${formatCurrency(ligada.valor)} · título ${ligada.titulos ?? "?"}`
              : `Baixa ${c.baixa_erp}: não está mais no Ciclone.`}
          </p>
          {ligada && Math.abs(ligada.valor - c.valor) >= 0.005 && (
            <p className={`text-sm ${TOM.alerta}`}>O valor da baixa é diferente do cheque.</p>
          )}
          {ligada?.voltou && (
            <p className={`text-sm ${TOM.vencido}`}>
              A dívida do cliente voltou para a cobrança.
            </p>
          )}
          {desligando ? (
            <div className="space-y-2">
              <input
                autoFocus
                aria-label="Motivo para desligar"
                placeholder="Motivo. Ex.: era de outro cheque"
                className={CAMPO}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <button className={SECUNDARIO} onClick={() => setDesligando(false)}>
                  Voltar
                </button>
                <button
                  disabled={gravando}
                  className={PERIGO}
                  onClick={() => void gravar(() => desvincularCheque(c.id, motivo))}
                >
                  Desligar
                </button>
              </div>
            </div>
          ) : (
            !ligada?.voltou && (
              <button
                onClick={() => setDesligando(true)}
                className={`min-h-[44px] text-sm font-medium hover:underline ${APOIO}`}
              >
                Baixa errada?
              </button>
            )
          )}
        </>
      ) : sugestoes.length === 0 ? (
        <p className={`text-sm ${APOIO}`}>Nenhuma baixa em cheque deste cliente sem cadastro.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-dark-border">
          {sugestoes.slice(0, 3).map(({ baixa: b, confere }) => (
            <li key={b.baixa} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${TINTA}`}>
                  {dataBR(b.data_cheque)} · {formatCurrency(b.valor)}
                </p>
                <p className={`break-words text-xs ${APOIO}`}>
                  {confere.length > 0 ? `Mesmo ${confere.join(", ")}` : "Só o cliente confere"}
                  {b.observacao && ` · ${b.observacao}`}
                </p>
              </div>
              <button
                disabled={gravando}
                className={`${SECUNDARIO} shrink-0`}
                onClick={() => void gravar(() => vincularCheque(c.id, b.baixa))}
              >
                É este
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default LigacaoCiclone;
