export const CAMPO =
  "w-full min-h-[44px] rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-base sm:text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500";
export const ROTULO = "mb-1 block text-sm font-medium text-gray-700 dark:text-dark-text";
export const BOTAO =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50 transition-colors";
export const PRIMARIO = `${BOTAO} bg-blue-600 text-white hover:bg-blue-700`;
export const SECUNDARIO = `${BOTAO} border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary`;
export const PERIGO = `${BOTAO} border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20`;
export const PAINEL =
  "rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary";
export const ERRO =
  "rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300";
export const APOIO = "text-gray-500 dark:text-dark-text-secondary";
export const TINTA = "text-gray-900 dark:text-dark-text";
export const TOM = {
  neutro: APOIO,
  alerta: "font-medium text-amber-700 dark:text-amber-400",
  vencido: "font-medium text-red-700 dark:text-red-400",
} as const;
