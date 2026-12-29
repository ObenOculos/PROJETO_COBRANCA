// WhatsApp: fonte unica de como o app abre uma conversa.
//
// Nao da para embutir o WhatsApp Web dentro do app: o web.whatsapp.com
// proibe ser exibido em iframe (X-Frame-Options/CSP), em qualquer navegador.
// O que da para fazer -- e o que resolve "abre uma aba nova a cada cliente" --
// e reaproveitar SEMPRE A MESMA aba: window.open com um nome fixo navega a
// aba existente em vez de criar outra.
//
// Computador: vai direto ao WhatsApp Web (web.whatsapp.com/send), sem a
// pagina intermediaria do wa.me. Celular: wa.me, que abre o aplicativo.

/** Nome da aba reaproveitada do WhatsApp Web. */
export const WHATSAPP_TAB = "whatsapp_cobranca";

const ehCelular = (): boolean =>
  typeof navigator !== "undefined" &&
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** So os digitos, com DDI 55 na frente quando o numero veio sem ele. */
const numeroComDdi = (telefone: string): string => {
  const digitos = (telefone || "").replace(/\D/g, "");
  if (!digitos) return "";
  return digitos.startsWith("55") && digitos.length > 11
    ? digitos
    : `55${digitos}`;
};

/**
 * Mascara enquanto digita: "(88) 9 9999-9999" (celular, 11 digitos) ou
 * "(88) 9999-9999" (fixo, 10). Colado com +55 na frente, o DDI sai.
 */
export const mascaraTelefone = (txt: string): string => {
  let d = (txt || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  const ddd = `(${d.slice(0, 2)}) `;
  const r = d.slice(2);
  if (d.length === 11) return `${ddd}${r[0]} ${r.slice(1, 5)}-${r.slice(5)}`;
  if (r.length <= 4) return `${ddd}${r}`;
  return `${ddd}${r.slice(0, 4)}-${r.slice(4)}`;
};

/** URL da conversa; "" quando nao ha numero. */
const urlWhatsApp = (telefone: string, mensagem?: string): string => {
  const numero = numeroComDdi(telefone);
  if (!numero) return "";
  const texto = mensagem ? encodeURIComponent(mensagem) : "";
  if (ehCelular()) {
    return `https://wa.me/${numero}${texto ? `?text=${texto}` : ""}`;
  }
  return `https://web.whatsapp.com/send?phone=${numero}${texto ? `&text=${texto}` : ""}`;
};

/**
 * Abre a conversa (na aba fixa, no computador). Sem numero, nao faz nada.
 *
 * Sem "noopener": com ele o navegador ignora o nome da aba e abre sempre
 * uma nova. Em troca, corta o vinculo da aba aberta com o app
 * (`opener = null`), que e a protecao que o noopener daria.
 */
export const abrirWhatsApp = (telefone: string, mensagem?: string): void => {
  const url = urlWhatsApp(telefone, mensagem);
  if (!url) return;
  const destino = ehCelular() ? "_blank" : WHATSAPP_TAB;
  // Extensao de navegador (bloqueador de pop-up) pode trocar window.open por
  // algo que nao e funcao, e o clique morria com erro (29/12). O link abre
  // igual, na mesma aba fixa. Sem noopener: ver acima.
  if (typeof window.open !== "function") {
    const link = document.createElement("a");
    link.href = url;
    link.target = destino;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }
  const aba = window.open(url, destino);
  if (aba) {
    try {
      aba.opener = null;
    } catch {
      // aba de outra origem ja carregada: o navegador pode recusar; inofensivo
    }
    aba.focus();
  }
};

/**
 * Manda um PDF pelo WhatsApp (padrao do app, 07/12: Simulacao, Extrato e
 * Acordo). O WhatsApp nao aceita anexo por link, entao:
 *  - celular (ou navegador que compartilha arquivo): abre o "Compartilhar"
 *    do aparelho ja com o PDF e o texto -- escolhe WhatsApp e o contato;
 *  - computador: baixa o PDF e abre a conversa do cliente com o texto; o
 *    arquivo se anexa arrastando da barra de downloads.
 * Devolve o que aconteceu para a tela avisar.
 */
export const enviarPdfPeloWhatsApp = async ({
  blob,
  nomeArquivo,
  telefone,
  texto,
}: {
  blob: Blob;
  nomeArquivo: string;
  telefone: string;
  texto: string;
}): Promise<"compartilhado" | "baixado" | "cancelado"> => {
  const arquivo = new File([blob], nomeArquivo, { type: "application/pdf" });
  if (
    ehCelular() &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [arquivo] })
  ) {
    try {
      await navigator.share({ files: [arquivo], text: texto });
      return "compartilhado";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelado";
      console.warn("Compartilhar o PDF falhou; baixando:", e);
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (telefone) abrirWhatsApp(telefone, texto);
  return "baixado";
};
