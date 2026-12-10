// Abrir um PDF para ver/imprimir SEM perder o nome do arquivo.
//
// Abrir o PDF cru numa aba (blob:) deixa o navegador sem saber o nome: quem
// salvava de la ficava com "Unknown" ou um codigo (10/12). Entao:
//  - computador: aba com barra propria (Baixar com o nome certo, Imprimir) e o
//    PDF embaixo, sem a barra do leitor, que salvaria sem nome;
//  - celular/tablet: baixa direto, ja com o nome.

const semLeitorEmbutido = (): boolean =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  // iPad se apresenta como Mac
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const baixar = (url: string, nomeArquivo: string) => {
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

const ESTILO = `
  html,body{margin:0;height:100%}
  body{display:flex;flex-direction:column;font:14px system-ui,sans-serif;background:#f3f4f6;color:#111827}
  header{display:flex;align-items:center;gap:8px;padding:8px 16px;background:#fff;border-bottom:1px solid #e5e7eb}
  header span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  a,button{font:600 14px system-ui,sans-serif;padding:8px 14px;border-radius:8px;border:1px solid #d1d5db;background:#fff;color:#374151;text-decoration:none;cursor:pointer}
  a{background:#4f46e5;border-color:#4f46e5;color:#fff}
  iframe{flex:1;width:100%;border:0}
`;

/**
 * Chame direto no clique: a aba abre antes de gerar o PDF, senao o navegador
 * bloqueia o popup. Aba bloqueada = baixa o arquivo.
 */
export const abrirPdfComNome = async (
  nomeArquivo: string,
  gerar: () => Promise<Blob>,
): Promise<void> => {
  const aba = semLeitorEmbutido() ? null : window.open("", "_blank");
  try {
    if (aba) {
      aba.document.title = nomeArquivo;
      aba.document.body.textContent = "Gerando o PDF…";
    }
    const url = URL.createObjectURL(await gerar());
    if (!aba || aba.closed) {
      baixar(url, nomeArquivo);
      return;
    }
    const doc = aba.document;
    const estilo = doc.createElement("style");
    estilo.textContent = ESTILO;
    doc.head.appendChild(estilo);

    const quadro = doc.createElement("iframe");
    quadro.title = nomeArquivo;
    quadro.src = `${url}#toolbar=0&navpanes=0`;

    const nome = doc.createElement("span");
    nome.textContent = nomeArquivo;
    const imprimir = doc.createElement("button");
    imprimir.type = "button";
    imprimir.textContent = "Imprimir";
    imprimir.onclick = () => {
      quadro.contentWindow?.focus();
      quadro.contentWindow?.print();
    };
    const link = doc.createElement("a");
    link.href = url;
    link.download = nomeArquivo;
    link.textContent = "Baixar PDF";

    const barra = doc.createElement("header");
    barra.append(nome, imprimir, link);
    doc.body.replaceChildren(barra, quadro);
  } catch (e) {
    aba?.close();
    throw e;
  }
};
