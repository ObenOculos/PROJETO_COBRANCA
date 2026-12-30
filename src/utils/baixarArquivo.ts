/** Baixa um conteudo gerado na tela, ja com o nome do arquivo. */
export const baixarArquivo = (
  conteudo: Uint8Array,
  tipo: string,
  nome: string,
): void => {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: tipo }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Espera o navegador ler o arquivo antes de soltar a memoria.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
