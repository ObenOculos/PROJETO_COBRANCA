import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Handshake, Loader2, Send, X } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useCollection } from "../../contexts/CollectionContext";
import {
  AcordoNovo,
  acordoLembrarEnvio,
  diaDoInstante,
  listarAcordosNovos,
  textoAcordoFinanceiro,
} from "../../services/acordosNovos";
import { avisarPendenciasMudaram } from "../../services/pendenciasCorrecoes";
import { formatCurrency } from "../../utils/formatters";
import { identificarCliente } from "../../utils/clienteNome";
import { diasDesde } from "../../utils/listaGestor";
import { abrirWhatsApp } from "../../utils/whatsapp";
import { lembreteJaVisto, marcarLembreteVisto } from "../../utils/lembreteAcordos";
import ClienteIdentificado from "../common/ClienteIdentificado";

/**
 * Lembrete ao entrar no app (29/12/2026): acordos que a pessoa fez e ainda nao
 * mandou ao financeiro. Aparece uma vez por login (App limpa a marca ao sair)
 * e volta no proximo enquanto houver algum.
 */
const LembreteAcordosFinanceiro: React.FC = () => {
  const { user } = useAuth();
  const { clientesRegistry, marcarAcordoEnviadoFinanceiro, acordoConfiguracaoPadrao } =
    useCollection();
  const [acordos, setAcordos] = useState<AcordoNovo[]>([]);
  const [enviados, setEnviados] = useState<Set<string>>(new Set());
  const [marcando, setMarcando] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [fechado, setFechado] = useState(false);
  const usuarioId = user?.id;

  useEffect(() => {
    if (!usuarioId || lembreteJaVisto(usuarioId)) return;
    let ativo = true;
    listarAcordosNovos()
      .then((lista) => {
        if (!ativo) return;
        setAcordos(
          lista
            .filter((a) => acordoLembrarEnvio(a, usuarioId))
            .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm)),
        );
      })
      .catch((e) => console.error("Erro ao buscar acordos sem envio:", e));
    return () => {
      ativo = false;
    };
  }, [usuarioId]);

  const fechar = useCallback(() => {
    if (usuarioId) marcarLembreteVisto(usuarioId);
    setFechado(true);
  }, [usuarioId]);

  if (!usuarioId || fechado || acordos.length === 0) return null;

  const numero = acordoConfiguracaoPadrao?.whatsappFinanceiro ?? "";
  const faltam = acordos.filter((a) => !enviados.has(a.id)).length;

  const marcar = async (a: AcordoNovo) => {
    setMarcando(a.id);
    setErro("");
    try {
      await marcarAcordoEnviadoFinanceiro(a.id);
      setEnviados((s) => new Set(s).add(a.id));
      avisarPendenciasMudaram();
    } catch (e) {
      console.error("Erro ao marcar envio:", e);
      setErro("Não foi possível registrar o envio. Tente de novo.");
    } finally {
      setMarcando(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-2 sm:p-4 z-[90]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Acordos para enviar ao financeiro"
        className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-4 py-4 border-b border-amber-200 dark:border-dark-border bg-amber-50 dark:bg-dark-bg flex items-start gap-3">
          <div className="p-2 rounded-full bg-amber-100 text-amber-800">
            <Handshake className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-dark-text">
              {faltam === 0
                ? "Tudo enviado ao financeiro"
                : faltam === 1
                  ? "1 acordo para enviar ao financeiro"
                  : `${faltam} acordos para enviar ao financeiro`}
            </h3>
            <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
              O financeiro só lança no sistema da loja depois que você envia.
            </p>
          </div>
          <button
            type="button"
            onClick={fechar}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded-full"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {(erro || !numero) && (
          <div
            className={`px-4 py-2 text-xs ${erro ? "text-red-700" : "text-gray-500 dark:text-dark-text-secondary"}`}
          >
            {erro ||
              "O WhatsApp do financeiro não está cadastrado (Configurações › Acordos). Envie por outro meio e marque aqui."}
          </div>
        )}
        <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-dark-border">
          {acordos.map((a) => {
            const cliente = identificarCliente(
              clientesRegistry.get(a.clienteDocumento),
              a.clienteNome ?? a.clienteDocumento,
            );
            const dias = diasDesde(a.criadoEm);
            return (
              <li
                key={a.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <ClienteIdentificado cliente={cliente} documento={a.clienteDocumento} />
                  <p className="mt-0.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                    <span className="font-semibold text-gray-900 dark:text-dark-text">
                      {formatCurrency(a.valorNegociado)}
                    </span>{" "}
                    · feito em {diaDoInstante(a.criadoEm)}
                    {dias > 0 ? ` · há ${dias} ${dias === 1 ? "dia" : "dias"}` : ""}
                  </p>
                </div>
                {enviados.has(a.id) ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Enviado
                  </span>
                ) : (
                  <div className="flex gap-2 flex-shrink-0">
                    {numero && (
                      <button
                        type="button"
                        disabled={marcando === a.id}
                        onClick={() => {
                          abrirWhatsApp(numero, textoAcordoFinanceiro(a, cliente, false));
                          void marcar(a);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        {marcando === a.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Enviar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={marcando === a.id}
                      onClick={() => void marcar(a)}
                      className="flex-1 whitespace-nowrap rounded-lg border border-gray-200 dark:border-dark-border px-3 py-2 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50"
                    >
                      Já enviei
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="px-4 py-3 border-t border-gray-200 dark:border-dark-border">
          <button
            type="button"
            onClick={fechar}
            className="w-full h-11 rounded-xl bg-gray-900 dark:bg-indigo-600 text-white font-semibold"
          >
            {faltam === 0 ? "Concluir" : "Ver depois"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LembreteAcordosFinanceiro;
