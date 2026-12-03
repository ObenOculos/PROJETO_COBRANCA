import React from "react";
import { createPortal } from "react-dom";

/**
 * Janela pequena por cima de um modal (editar parcelas, pedir liberacao...).
 * Fica num portal com fundo escuro na tela inteira: presa dentro do painel
 * do modal, a borda e os cantos do painel apareciam claros em volta.
 * Acima dos modais (z-100/110) e abaixo do calendario (SeletorData, z-130),
 * para o calendario abrir por cima dela.
 */
export default function JanelaSobreModal({
  tituloId,
  children,
}: {
  /** id do titulo da janela (aria-labelledby). */
  tituloId: string;
  children: React.ReactNode;
}) {
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={tituloId}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4"
    >
      {children}
    </div>,
    document.body,
  );
}
