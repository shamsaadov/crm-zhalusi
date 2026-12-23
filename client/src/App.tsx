import { Switch, Route, Redirect, Router as LocationRouter, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import { ReportAccessProvider } from "@/contexts/report-access-context";
import { CommandPalette } from "@/components/command-palette";
import { ChatWidget } from "@/components/chat-widget";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import RegisterPage from "@/pages/register";
import OrdersPage from "@/pages/orders";
import OrderDocumentPage from "@/pages/orders/document";
import { ProductionWorkPage, ProductionReadyPage } from "@/pages/production";
import FinancePage from "@/pages/finance";
import WarehousePage from "@/pages/warehouse";
import DirectoriesOverviewPage from "@/pages/directories/overview";
import DirectoryListPage from "@/pages/directories/list";
import DirectoryCardPage from "@/pages/directories/card";
import DDSReportPage from "@/pages/reports/dds";
import ProfitReportPage from "@/pages/reports/profit";
import ARAPReportPage from "@/pages/reports/ar-ap";
import CashTotalReportPage from "@/pages/reports/cash-total";
import ProfilePage from "@/pages/profile";
import DashboardPage from "@/pages/dashboard";
import KanbanPage from "@/pages/kanban";
import AuditLogPage from "@/pages/audit-log";
import NotificationsPage from "@/pages/notifications";
import AppNotificationsPage from "@/pages/app-notifications";
import SectionPage from "@/pages/section";
import DeletionsPage from "@/pages/settings/deletions";
import WhatsappSettingsPage from "@/pages/settings/whatsapp";
import CoefficientsPage from "@/pages/directories/coefficients";
import {
  AllOperationsJournalPage,
  ExpenseJournalPage,
  IncomeJournalPage,
  TransferJournalPage,
} from "@/pages/finance/journal";
import FinanceDocumentPage from "@/pages/finance/document";
import SettlementsPage from "@/pages/finance/settlements";
import SettlementStatementPage from "@/pages/finance/settlement-statement";
import ReceiptsJournalPage from "@/pages/warehouse/receipts";
import ReceiptDocumentPage from "@/pages/warehouse/receipt-document";
import StockPage from "@/pages/warehouse/stock";
import WriteoffsJournalPage from "@/pages/warehouse/writeoffs";
import AdjustmentsJournalPage from "@/pages/warehouse/adjustments";
import PnlReportPage from "@/pages/reports/pnl";
import CashFlowReportPage from "@/pages/reports/cash-flow";
import BalanceReportPage from "@/pages/reports/balance";
import { WorkspaceTabsProvider } from "@/lib/workspace-tabs";
import { UnsavedGuardDialog, useGuardedLocation } from "@/lib/unsaved-guard";
import StaffSettingsPage from "@/pages/settings/staff";
import ShopBoardPage from "@/pages/shop";
import { useAccess } from "@/lib/access";
import { Layout } from "@/components/layout";
import { Loader2, Lock } from "lucide-react";

function ProtectedRoute({ component: Component }: { component: React.ComponentType }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <Redirect to="/login" />;
  }

  return <AllowedPage component={Component} />;
}

function AllowedPage({ component: Component }: { component: React.ComponentType }) {
  const [location] = useLocation();
  const { canPath, can } = useAccess();
  return (
    <>
      <CommandPalette />
      {can("reports") && <ChatWidget />}
      {canPath(location) ? <Component /> : <NoAccessPage />}
    </>
  );
}

function NoAccessPage() {
  return (
    <Layout title="Нет доступа">
      <div className="flex max-w-xl items-start gap-3 rounded-md border border-[var(--ues-border)] bg-[var(--ues-surface,#fff)] p-5 text-[13px]">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ues-muted)]" />
        <div>
          <div className="mb-1 font-semibold text-[var(--ues-text)]">Этот раздел вашей должности недоступен</div>
          <div className="text-[var(--ues-muted)]">Если он нужен для работы — попросите собственника открыть доступ.</div>
        </div>
      </div>
    </Layout>
  );
}

function HomeRedirect() {
  const { homePath } = useAccess();
  return <Redirect to={homePath()} />;
}

function PublicRoute({ component: Component }: { component: React.ComponentType }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (user) {
    return <HomeRedirect />;
  }

  return <Component />;
}

function Router() {
  return (
    <Switch>
      <Route path="/login">
        <PublicRoute component={LoginPage} />
      </Route>
      <Route path="/shop" component={ShopBoardPage} />
      <Route path="/register">
        <PublicRoute component={RegisterPage} />
      </Route>
      <Route path="/dashboard">
        <ProtectedRoute component={DashboardPage} />
      </Route>
      <Route path="/orders">
        <ProtectedRoute component={OrdersPage} />
      </Route>
      <Route path="/orders/new">
        <ProtectedRoute component={OrderDocumentPage} />
      </Route>
      <Route path="/orders/doc/:id">
        <ProtectedRoute component={OrderDocumentPage} />
      </Route>
      <Route path="/production">
        <ProtectedRoute component={ProductionWorkPage} />
      </Route>
      <Route path="/production/ready">
        <ProtectedRoute component={ProductionReadyPage} />
      </Route>
      <Route path="/kanban">
        <ProtectedRoute component={KanbanPage} />
      </Route>
      <Route path="/finance">
        <ProtectedRoute component={AllOperationsJournalPage} />
      </Route>
      <Route path="/finance/classic">
        <ProtectedRoute component={FinancePage} />
      </Route>
      <Route path="/finance/income">
        <ProtectedRoute component={IncomeJournalPage} />
      </Route>
      <Route path="/finance/expense">
        <ProtectedRoute component={ExpenseJournalPage} />
      </Route>
      <Route path="/finance/transfers">
        <ProtectedRoute component={TransferJournalPage} />
      </Route>
      <Route path="/finance/settlements">
        <ProtectedRoute component={SettlementsPage} />
      </Route>
      <Route path="/finance/settlements/:kind/:id">
        <ProtectedRoute component={SettlementStatementPage} />
      </Route>
      <Route path="/finance/new/:kind">
        <ProtectedRoute component={FinanceDocumentPage} />
      </Route>
      <Route path="/finance/doc/:id">
        <ProtectedRoute component={FinanceDocumentPage} />
      </Route>
      <Route path="/warehouse">
        <ProtectedRoute component={ReceiptsJournalPage} />
      </Route>
      <Route path="/warehouse/classic">
        <ProtectedRoute component={WarehousePage} />
      </Route>
      <Route path="/warehouse/receipt/:id">
        <ProtectedRoute component={ReceiptDocumentPage} />
      </Route>
      <Route path="/warehouse/stock">
        <ProtectedRoute component={StockPage} />
      </Route>
      <Route path="/warehouse/writeoffs">
        <ProtectedRoute component={WriteoffsJournalPage} />
      </Route>
      <Route path="/warehouse/adjustments">
        <ProtectedRoute component={AdjustmentsJournalPage} />
      </Route>
      <Route path="/lists">
        <ProtectedRoute component={DirectoriesOverviewPage} />
      </Route>
      <Route path="/lists/coefficients">
        <ProtectedRoute component={CoefficientsPage} />
      </Route>
      <Route path="/lists/:entity">
        <ProtectedRoute component={DirectoryListPage} />
      </Route>
      <Route path="/lists/:entity/:id">
        <ProtectedRoute component={DirectoryCardPage} />
      </Route>
      <Route path="/settings/deletions">
        <ProtectedRoute component={DeletionsPage} />
      </Route>
      <Route path="/settings/staff">
        <ProtectedRoute component={StaffSettingsPage} />
      </Route>
      <Route path="/settings/whatsapp">
        <ProtectedRoute component={WhatsappSettingsPage} />
      </Route>
      <Route path="/section/:key">
        <ProtectedRoute component={SectionPage} />
      </Route>
      <Route path="/reports/pnl">
        <ProtectedRoute component={PnlReportPage} />
      </Route>
      <Route path="/reports/cash-flow">
        <ProtectedRoute component={CashFlowReportPage} />
      </Route>
      <Route path="/reports/balance">
        <ProtectedRoute component={BalanceReportPage} />
      </Route>
      <Route path="/reports/dds">
        <ProtectedRoute component={DDSReportPage} />
      </Route>
      <Route path="/reports/profit">
        <ProtectedRoute component={ProfitReportPage} />
      </Route>
      <Route path="/reports/ar-ap">
        <ProtectedRoute component={ARAPReportPage} />
      </Route>
      <Route path="/reports/cash-total">
        <ProtectedRoute component={CashTotalReportPage} />
      </Route>
      <Route path="/audit-log">
        <ProtectedRoute component={AuditLogPage} />
      </Route>
      <Route path="/notifications">
        <ProtectedRoute component={NotificationsPage} />
      </Route>
      <Route path="/app-notifications">
        <ProtectedRoute component={AppNotificationsPage} />
      </Route>
      <Route path="/profile">
        <ProtectedRoute component={ProfilePage} />
      </Route>
      <Route path="/">
        <ProtectedRoute component={HomeRedirect} />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ReportAccessProvider>
            <TooltipProvider>
              <Toaster />
              <LocationRouter hook={useGuardedLocation}>
                <WorkspaceTabsProvider>
                  <Router />
                </WorkspaceTabsProvider>
              </LocationRouter>
              <UnsavedGuardDialog />
            </TooltipProvider>
          </ReportAccessProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
