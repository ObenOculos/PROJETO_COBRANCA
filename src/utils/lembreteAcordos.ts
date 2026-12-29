// Marca "ja vi o lembrete de acordos neste login" (LembreteAcordosFinanceiro).
// sessionStorage: sobrevive ao F5; App limpa quando a pessoa sai.
const CHAVE = "lembreteAcordosVisto";

export const lembreteJaVisto = (usuarioId: string): boolean => {
  try {
    return sessionStorage.getItem(CHAVE) === usuarioId;
  } catch {
    return false;
  }
};

export const marcarLembreteVisto = (usuarioId: string): void => {
  try {
    sessionStorage.setItem(CHAVE, usuarioId);
  } catch {
    // sem storage: o lembrete volta no proximo F5
  }
};

export const limparLembreteVisto = (): void => {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch {
    // sem storage
  }
};
