import { useState } from "react";
import { FileDown, Loader2, MessageCircle } from "lucide-react";
import AvisoTopo from "./AvisoTopo";
import { enviarPdfPeloWhatsApp } from "../../utils/whatsapp";

/**
 * Botao padrao "PDF no WhatsApp" (07/12): o mesmo na Simulacao, no Extrato
 * e no Acordo. Gera o PDF so no clique e manda pelo WhatsApp
 * (utils/whatsapp.enviarPdfPeloWhatsApp): no celular abre o Compartilhar com
 * o arquivo; no computador baixa o PDF e abre a conversa do cliente.
 *
 * aparencia: "quadrado" (icone 48px, rodape da Simulacao), "pilula" (botao
 * pequeno verde, rodape do Acordo) ou "menu" (linha de menu, Ficha).
 */
export default function EnviarPdfWhatsApp({
  gerar,
  telefone,
  texto,
  aparencia = "pilula",
  rotulo = "WhatsApp",
  disabled = false,
  onDepois,
}: {
  gerar: () => Promise<{ blob: Blob; nomeArquivo: string }>;
  telefone: string;
  texto: string;
  aparencia?: "quadrado" | "pilula" | "menu";
  rotulo?: string;
  disabled?: boolean;
  /** Ex.: fechar o menu da Ficha. */
  onDepois?: () => void;
}) {
  const [gerando, setGerando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; tipo: "erro" | "info" } | null>(null);

  const enviar = async () => {
    if (gerando) return;
    setGerando(true);
    try {
      const { blob, nomeArquivo } = await gerar();
      const r = await enviarPdfPeloWhatsApp({ blob, nomeArquivo, telefone, texto });
      if (r === "baixado") {
        setAviso({
          tipo: "info",
          texto: telefone
            ? "PDF baixado e WhatsApp do cliente aberto: arraste o arquivo para a conversa."
            : "PDF baixado. O cliente não tem telefone cadastrado: anexe o arquivo na conversa dele.",
        });
      }
    } catch (e) {
      console.error("Falha ao gerar/enviar o PDF:", e);
      setAviso({ tipo: "erro", texto: "Não foi possível gerar o PDF. Tente de novo." });
    } finally {
      setGerando(false);
      onDepois?.();
    }
  };

  const icone = gerando ? (
    <Loader2 className={`${aparencia === "quadrado" ? "h-5 w-5" : "h-4 w-4"} animate-spin`} />
  ) : (
    <MessageCircle className={aparencia === "quadrado" ? "h-5 w-5" : aparencia === "menu" ? "h-4 w-4 text-green-600" : "h-3.5 w-3.5"} />
  );
  const titulo = telefone
    ? "Gera o PDF e manda pelo WhatsApp do cliente"
    : "Gera o PDF para mandar pelo WhatsApp (cliente sem telefone cadastrado)";

  return (
    <>
      {aparencia === "quadrado" && (
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={disabled || gerando}
          aria-label={rotulo}
          title={titulo}
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-green-600 text-white hover:bg-green-700 disabled:opacity-40"
        >
          {icone}
          <span className="absolute -bottom-1.5 rounded border border-green-600 bg-white px-1 text-[9px] font-bold leading-tight text-green-700">
            PDF
          </span>
        </button>
      )}
      {aparencia === "pilula" && (
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={disabled || gerando}
          title={titulo}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-40"
        >
          {icone}
          {gerando ? "Gerando…" : rotulo}
        </button>
      )}
      {aparencia === "menu" && (
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={disabled || gerando}
          title={titulo}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left disabled:opacity-50"
        >
          {icone}
          {gerando ? "Gerando PDF…" : rotulo}
        </button>
      )}
      <AvisoTopo
        mensagem={aviso?.texto}
        tipo={aviso?.tipo}
        duracaoMs={aviso?.tipo === "info" ? 8000 : 6000}
        onFechar={() => setAviso(null)}
      />
    </>
  );
}

/**
 * Botao padrao "Baixar PDF" (07/12), par do EnviarPdfWhatsApp: mesmas
 * aparencias, gera o PDF so no clique e baixa o arquivo.
 */
export function BaixarPdf({
  gerar,
  aparencia = "pilula",
  rotulo = "Baixar PDF",
  disabled = false,
}: {
  gerar: () => Promise<{ blob: Blob; nomeArquivo: string }>;
  aparencia?: "quadrado" | "pilula";
  rotulo?: string;
  disabled?: boolean;
}) {
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState("");
  const baixar = async () => {
    if (gerando) return;
    setGerando(true);
    try {
      const { blob, nomeArquivo } = await gerar();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeArquivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      console.error("Falha ao gerar o PDF:", e);
      setErro("Não foi possível gerar o PDF. Tente de novo.");
    } finally {
      setGerando(false);
    }
  };
  const icone = gerando ? (
    <Loader2 className={`${aparencia === "quadrado" ? "h-5 w-5" : "h-3.5 w-3.5"} animate-spin`} />
  ) : (
    <FileDown className={aparencia === "quadrado" ? "h-5 w-5" : "h-3.5 w-3.5"} />
  );
  return (
    <>
      {aparencia === "quadrado" ? (
        <button
          type="button"
          onClick={() => void baixar()}
          disabled={disabled || gerando}
          aria-label={rotulo}
          title="Baixa a proposta em PDF"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40 dark:border-dark-border dark:text-dark-text dark:hover:bg-dark-bg-tertiary"
        >
          {icone}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void baixar()}
          disabled={disabled || gerando}
          title="Baixa a proposta em PDF"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
        >
          {icone}
          {gerando ? "Gerando…" : rotulo}
        </button>
      )}
      <AvisoTopo mensagem={erro} onFechar={() => setErro("")} />
    </>
  );
}
