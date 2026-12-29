import React, { Suspense } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import DarkModeToggle from "../components/common/DarkModeToggle";
import OfflineIndicator from "../components/common/OfflineIndicator";
import GlobalLoading from "../components/common/GlobalLoading";

const FinanceiroModulo = React.lazy(() => import("./FinanceiroModulo"));

/** App do perfil Financeiro: so este modulo, sem os contextos da cobranca
 * (nada de carteira, notificacoes ou visitas). */
const AppFinanceiro: React.FC = () => {
  const { user, logout } = useAuth();
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-sm font-semibold text-white">
            FV
          </span>
          <span className="truncate text-sm font-medium text-gray-900 dark:text-dark-text">
            {user?.name}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <DarkModeToggle />
          <button
            onClick={logout}
            className="inline-flex min-h-[44px] items-center gap-2 px-2 text-sm font-medium text-red-600 dark:text-red-400"
          >
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 text-gray-900 dark:text-dark-text">
        <Suspense fallback={<GlobalLoading message="Carregando..." />}>
          <FinanceiroModulo gestor={false} />
        </Suspense>
      </main>
      <OfflineIndicator />
    </div>
  );
};

export default AppFinanceiro;
