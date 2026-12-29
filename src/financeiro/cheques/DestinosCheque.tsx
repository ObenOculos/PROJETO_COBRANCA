import React, { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Destino, TipoDestino, mensagemErro, salvarDestino } from "./chequesApi";
import { APOIO, CAMPO, ERRO, PAINEL, PRIMARIO, SECUNDARIO, TINTA } from "./estilo";

const TITULO: Record<TipoDestino, string> = {
  fornecedor: "Fornecedores",
  conta: "Contas para depósito",
};

/** Gestor: inclui, renomeia ou desativa. Cheque antigo guarda o nome da epoca. */
const DestinosCheque: React.FC<{
  destinos: Destino[];
  onVoltar: () => void;
  onMudou: () => Promise<void>;
}> = ({ destinos, onVoltar, onMudou }) => {
  const [novo, setNovo] = useState<Record<TipoDestino, string>>({ fornecedor: "", conta: "" });
  const [editando, setEditando] = useState<{ id: number; nome: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const gravar = async (acao: () => Promise<unknown>, depois?: () => void) => {
    if (gravando) return;
    setGravando(true);
    setErro(null);
    try {
      await acao();
      depois?.();
      await onMudou();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setGravando(false);
    }
  };

  const link = "min-h-[44px] px-2 text-sm font-medium text-gray-600 dark:text-dark-text-secondary";
  return (
    <div className="space-y-4">
      <button onClick={onVoltar} className={SECUNDARIO}>
        <ArrowLeft className="h-4 w-4" /> Voltar aos cheques
      </button>
      {erro && (
        <p role="alert" className={ERRO}>
          {erro}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {(["fornecedor", "conta"] as const).map((tipo) => (
          <section key={tipo} className={`${PAINEL} space-y-3 p-4`}>
            <h3 className={`font-bold ${TINTA}`}>{TITULO[tipo]}</h3>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void gravar(
                  () => salvarDestino(null, tipo, novo[tipo]),
                  () => setNovo((n) => ({ ...n, [tipo]: "" })),
                );
              }}
            >
              <input
                aria-label={tipo === "conta" ? "Nova conta" : "Novo fornecedor"}
                placeholder={tipo === "conta" ? "Ex.: Focco · Bradesco" : "Nome do fornecedor"}
                className={CAMPO}
                value={novo[tipo]}
                onChange={(e) => setNovo((n) => ({ ...n, [tipo]: e.target.value }))}
              />
              <button type="submit" disabled={gravando} className={PRIMARIO}>
                Incluir
              </button>
            </form>
            <ul className="divide-y divide-gray-100 dark:divide-dark-border">
              {destinos
                .filter((d) => d.tipo === tipo)
                .map((d) =>
                  editando?.id === d.id ? (
                    <li key={d.id} className="flex gap-2 py-2">
                      <input
                        aria-label="Nome"
                        autoFocus
                        className={CAMPO}
                        value={editando.nome}
                        onChange={(e) => setEditando({ id: d.id, nome: e.target.value })}
                      />
                      <button
                        disabled={gravando}
                        className={PRIMARIO}
                        onClick={() =>
                          void gravar(
                            () => salvarDestino(d.id, tipo, editando.nome, d.ativo),
                            () => setEditando(null),
                          )
                        }
                      >
                        Salvar
                      </button>
                      <button className={link} onClick={() => setEditando(null)}>
                        Voltar
                      </button>
                    </li>
                  ) : (
                    <li key={d.id} className="flex items-center gap-1 py-1">
                      <span
                        className={`min-w-0 flex-1 break-words text-sm ${d.ativo ? TINTA : APOIO}`}
                      >
                        {d.nome}
                        {!d.ativo && " (desativado)"}
                      </span>
                      <button
                        className={link}
                        onClick={() => setEditando({ id: d.id, nome: d.nome })}
                      >
                        Renomear
                      </button>
                      <button
                        className={link}
                        disabled={gravando}
                        onClick={() =>
                          void gravar(() => salvarDestino(d.id, tipo, d.nome, !d.ativo))
                        }
                      >
                        {d.ativo ? "Desativar" : "Reativar"}
                      </button>
                    </li>
                  ),
                )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
};

export default DestinosCheque;
