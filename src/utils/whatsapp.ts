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

/** Abre a url na aba fixa (computador) ou em aba nova (celular). */
const abrirAba = (url: string): void => {
  const aba = window.open(url, ehCelular() ? "_blank" : WHATSAPP_TAB);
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
 * Manda um texto sem destinatario: o WhatsApp abre com a mensagem pronta e
 * a pessoa escolhe o contato ou grupo (ex.: lista para o chefe).
 */
export const compartilharWhatsApp = (mensagem: string): void => {
  const texto = encodeURIComponent(mensagem);
  abrirAba(
    ehCelular()
      ? `https://wa.me/?text=${texto}`
      : `https://web.whatsapp.com/send?text=${texto}`,
  );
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
  abrirAba(url);
};
