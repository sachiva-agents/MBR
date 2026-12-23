import { BrowserRouter as Router, Navigate, Route, Routes, useLocation, Outlet } from "react-router-dom";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import API from "./api";
const RestaurantProvider = lazy(() => import("./Context/RestaurantContext.jsx").then(m => ({default:m.RestaurantProvider})));
import DashboardFooter from "./components/Dashboard/DashboardFooter";
import Header from "./components/Header/Header";
import ProtectedRoute from "./components/ProtectedRoute";
import Sidebar from "./components/Sidebar/Sidebar";
import RoleHomeRedirect from "./components/RoleHomeRedirect";
const Stayover = lazy(() => import("./components/Dashboard/Stayover"));
import Login from "./pages/Login";
import Register from "./pages/Register";
import NotFound from "./pages/NotFound";
import ErrorBoundary from "./components/ErrorBoundary";

const InventoryHubPage = lazy(() => import("./pages/InventoryHubPage"));
const InventoryMastersModulePage = lazy(() => import("./pages/InventoryMastersModulePage"));
const InventoryItemsPage = lazy(() => import("./pages/InventoryItemsPage"));
const InventoryVendorsPage = lazy(() => import("./pages/InventoryVendorsPage"));
const InventoryPurchasesPage = lazy(() => import("./pages/InventoryPurchasesPage"));
const InventoryReportsPage = lazy(() => import("./pages/InventoryReportsPage"));
const InventoryUnitsPage = lazy(() => import("./pages/InventoryUnitsPage"));
const InventoryCategoriesPage = lazy(() => import("./pages/InventoryCategoriesPage"));
const InventoryStockCategoriesPage = lazy(() => import("./pages/InventoryStockCategoriesPage"));
const InventoryMenuItemsPage = lazy(() => import("./pages/InventoryMenuItemsPage"));
const InventoryMenuListPage = lazy(() => import("./pages/InventoryMenuListPage"));
const MenuRecipeModulePage = lazy(() => import("./pages/MenuRecipeModulePage"));
const AddMenuItemPage = lazy(() => import("./components/Restaurant/AddMenuItemPage"));
const EditToken = lazy(() => import("./components/Restaurant/EditToken"));
const MenuPage = lazy(() => import("./components/Restaurant/MenuPage"));
const Payment = lazy(() => import("./components/Restaurant/Payment"));
const PaymentBills = lazy(() => import("./components/Restaurant/PaymentBills"));
const PayNowPage = lazy(() => import("./components/Restaurant/PayNowPage"));
const Roomitem = lazy(() => import("./components/Restaurant/Roomitem"));
const TablePage = lazy(() => import("./components/Restaurant/TablePage"));
const TokenItemsPage = lazy(() => import("./components/Restaurant/TokenItempage"));
const TokenPage = lazy(() => import("./components/Restaurant/TokenPage"));
const Accounts = lazy(() => import("./pages/Accounts"));
const BankReconciliation = lazy(() => import("./pages/BankReconciliation"));
const ReconciliationDataPage = lazy(() => import("./pages/ReconciliationDataPage"));
const AccountsCustomerInvoices = lazy(() => import("./pages/AccountsCustomerInvoices"));
const AccountsDashboard = lazy(() => import("./pages/AccountsDashboard"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const BackupSettings = lazy(() => import("./pages/BackupSettings"));
const ResortDetails = lazy(() => import("./pages/ResortDetails"));
const Settings = lazy(() => import("./pages/Settings"));
const Assignment = lazy(() => import("./pages/Assignments"));
const AssignmentNotification = lazy(() => import("./pages/assignmentnotification"));
const Attendance = lazy(() => import("./pages/Attendance"));
const ZkAttendance = lazy(() => import("./pages/ZkAttendance"));
const Payroll = lazy(() => import("./pages/Payroll"));
const SalaryManagement = lazy(() => import("./pages/SalaryManagement"));
const MyAttendance = lazy(() => import("./pages/MyAttendance"));
const Banquet = lazy(() => import("./pages/Banquet"));
const CustomerInvoicePage = lazy(() => import("./pages/CustomerInvoicePage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Hotel = lazy(() => import("./pages/Hotel"));
const Housekeeping = lazy(() => import("./pages/Housekeeping"));
const HousekeepingDashboard = lazy(() => import("./pages/HousekeepingDashboard"));
const HousekeeperNotification = lazy(() => import("./pages/housekeepernotification"));
const Kitchen = lazy(() => import("./pages/Kitchen"));
const KitchenDashboard = lazy(() => import("./pages/KitchenDashboard"));
const ChefDashboard = lazy(() => import("./pages/ChefDashboard"));
const ChefInventoryPage = lazy(() => import("./pages/ChefInventoryPage"));
const AdminChefIssuePage = lazy(() => import("./pages/AdminChefIssuePage"));
const WaiterDeliveryQueue = lazy(() => import("./pages/WaiterDeliveryQueue"));
const Employees = lazy(() => import("./pages/Employees"));
const ManagerDashboard = lazy(() => import("./pages/ManagerDashboard"));
const PaymentDesk = lazy(() => import("./pages/PaymentDesk"));
const Profile = lazy(() => import("./pages/Profile"));
const ReceptionDashboard = lazy(() => import("./pages/ReceptionDashboard"));
const Reports = lazy(() => import("./pages/Reports"));
const RestaurantDashboard = lazy(() => import("./pages/RestaurantDashboard"));
const RestaurantPOS = lazy(() => import("./pages/RestaurantPOS"));
const WaiterNotifications = lazy(() => import("./pages/WaiterNotifications"));
const LiveBoard = lazy(() => import("./pages/LiveBoard"));
const PrintManagement = lazy(() => import("./pages/PrintManagement"));
const StaffDashboard = lazy(() => import("./pages/StaffDashboard"));
const User = lazy(() => import("./pages/User"));
const AuditReport = lazy(() => import("./pages/reports/AuditReport"));
const CollectionReport = lazy(() => import("./pages/reports/CollectionReport"));
const DaywiseCollection = lazy(() => import("./pages/reports/DaywiseCollection"));
const IncomeExpenditure = lazy(() => import("./pages/reports/IncomeExpenditure"));
const SalesReport = lazy(() => import("./pages/reports/SalesReport"));
const ReportsSuite = lazy(() => import("./pages/reports/ReportsSuite"));

function isValidSession(data) {
  return Boolean(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      data.id &&
      data.role
  );
}

const ROLES = {
  ALL: ["admin", "manager", "receptionist", "waiter", "kitchen", "chef", "housekeeping", "accountant", "staff", "cleaner"],
  ADMIN_ONLY: ["admin"],
  HOTEL: ["admin", "manager", "receptionist", "accountant", "housekeeping"],
  RESTAURANT: ["admin", "manager", "waiter", "kitchen", "chef", "receptionist"],
  KITCHEN: ["admin", "manager", "kitchen", "chef"],
  ACCOUNTS: ["admin", "manager", "accountant"],
  INVENTORY: ["admin", "manager", "kitchen", "chef", "receptionist"],
  HOUSEKEEPING: ["admin", "manager", "housekeeping", "receptionist"],
  BANQUET: ["admin", "manager", "receptionist"],
  REPORTS: ["admin", "manager", "accountant"],
  AUDIT: ["admin", "manager", "accountant"],
  ASSIGNMENTS: ["admin", "manager", "receptionist", "housekeeping", "accountant", "staff", "cleaner"],
  ASSIGNMENT_NOTIFICATIONS: ["admin", "manager", "receptionist", "housekeeping", "accountant", "staff", "cleaner"],
  CHEF_ISSUE_ADMIN: ["admin", "manager"],
  CHEF_ISSUE_SELF: ["chef", "kitchen"],
};

const HEADER_HEIGHT = 92;
const MOBILE_HEADER_HEIGHT = 128;
const HEADER_CONTENT_GAP = 18;

function Layout({ children, setIsAuthenticated, fullWidth }) {
  const location = useLocation();
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [footerOverlap, setFooterOverlap] = useState(0);
  const scrollContainerRef = useRef(null);
  const sidebarWidth = isMobile ? 0 : sidebarOpen ? 224 : 68;
  const showDashboardFooter = /^\/(?:[a-z]+-)?dashboard\/?$/.test(location.pathname);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (mobile) setSidebarOpen(false);
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!showDashboardFooter || isMobile) {
      setFooterOverlap(0);
      return undefined;
    }

    const syncFooterOverlap = () => {
      const scrollContainer = scrollContainerRef.current;
      const footer = document.getElementById("dashboard-footer");
      if (!footer || !scrollContainer) {
        setFooterOverlap(0);
        return;
      }

      const footerRect = footer.getBoundingClientRect();
      const containerRect = scrollContainer.getBoundingClientRect();
      const overlap = Math.max(0, Math.round(containerRect.bottom - footerRect.top));
      setFooterOverlap(overlap);
    };

    syncFooterOverlap();
    const scrollContainer = scrollContainerRef.current;
    scrollContainer?.addEventListener("scroll", syncFooterOverlap, { passive: true });
    window.addEventListener("resize", syncFooterOverlap);

    return () => {
      scrollContainer?.removeEventListener("scroll", syncFooterOverlap);
      window.removeEventListener("resize", syncFooterOverlap);
    };
  }, [isMobile, showDashboardFooter]);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-slate-50">
      {!isMobile ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-30 border-r border-white/10 bg-[linear-gradient(180deg,#081225_0%,#0b1730_55%,#09101f_100%)] shadow-[0_18px_40px_rgba(2,8,23,0.2)]"
          style={{ width: sidebarWidth }}
        />
      ) : null}
      <Sidebar
        desktopWidth={sidebarWidth}
        footerOverlap={showDashboardFooter && !isMobile ? footerOverlap : 0}
        isMobile={isMobile}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        setIsAuthenticated={setIsAuthenticated}
      />
      <div
        className="flex min-h-screen flex-col transition-all duration-300"
        style={{
          marginLeft: isMobile ? 0 : fullWidth ? 0 : sidebarWidth,
          width: isMobile ? "100%" : fullWidth ? "100%" : `calc(100% - ${sidebarWidth}px)`,
        }}
      >
        <Header
          setIsAuthenticated={setIsAuthenticated}
          sidebarOffset={isMobile ? 0 : sidebarWidth}
          isMobile={isMobile}
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
        />
        <div
          ref={scrollContainerRef}
          className="resort-content min-w-0 flex-1 overflow-y-auto"
          style={{ paddingTop: `${(isMobile ? MOBILE_HEADER_HEIGHT : HEADER_HEIGHT) + HEADER_CONTENT_GAP}px` }}
        >
          <div
            className={fullWidth ? "p-3 sm:p-4 lg:p-5" : "p-3 sm:p-4 lg:p-5"}
            style={
              fullWidth && !isMobile
                ? { paddingLeft: `${sidebarWidth + 12}px` }
                : undefined
            }
          >
            <Suspense fallback={<div role="status" className="p-6 text-slate-600">Loading page...</div>}>
              {children}
            </Suspense>
          </div>
        </div>
      </div>
      {showDashboardFooter ? (
        <DashboardFooter contentOffset={isMobile ? 0 : sidebarWidth} />
      ) : null}
    </div>
  );
}

function AppRoutes({ isAuthenticated, setIsAuthenticated, protect }) {
  const location = useLocation();
  const isAuthRoute =
    location.pathname === "/login" || location.pathname === "/register";

  // While the session is being verified, render a minimal splash
  if (isAuthenticated === null) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  // Auth routes render WITHOUT the desktop wrapper
  if (isAuthRoute) {
    return (
      <Routes>
        <Route
          path="/login"
          element={
            isAuthenticated ? (
              <RoleHomeRedirect />
            ) : (
              <Login setIsAuthenticated={setIsAuthenticated} />
            )
          }
        />
        <Route
          path="/register"
          element={isAuthenticated ? <RoleHomeRedirect /> : <Register />}
        />
        <Route path="/" element={<RoleHomeRedirect />} />
        <Route path="/404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    );
  }

  // All other routes render with the desktop layout shell
  return (
    <div className="desktop-scale-shell">
      <div className="desktop-scale-content">
        <Routes>
          <Route path="/" element={<RoleHomeRedirect />} />
          <Route path="/dashboard" element={protect(<Dashboard />, ["admin"], { fullWidth: true })} />
          <Route path="/manager-dashboard" element={protect(<ManagerDashboard />, ["manager"])} />
          <Route
            path="/reception-dashboard"
            element={protect(<ReceptionDashboard />, ["receptionist"])}
          />
          <Route
            path="/housekeeping-dashboard"
            element={protect(<HousekeepingDashboard />, ["housekeeping"])}
          />
          <Route
            path="/accounts-dashboard"
            element={protect(<AccountsDashboard />, ["accountant"])}
          />
          <Route path="/kitchen-dashboard" element={protect(<KitchenDashboard />, ["kitchen"])} />
          <Route path="/chef-dashboard" element={protect(<ChefDashboard />, ["chef"])} />
          <Route
            path="/restaurant-dashboard"
            element={protect(<RestaurantDashboard />, ROLES.RESTAURANT)}
          />
          <Route path="/staff-dashboard" element={protect(<StaffDashboard />, ["staff", "cleaner"])} />
          <Route path="/stayover" element={protect(<Stayover />, ["admin", "manager"])} />

          <Route path="/profile" element={protect(<Profile />, ROLES.ALL)} />
          <Route path="/attendance" element={protect(<Attendance />, ["admin","manager","accountant"])} />
          <Route path="/zk-attendance" element={protect(<ZkAttendance />, ["admin"])} />
          <Route path="/my-attendance" element={protect(<MyAttendance />, ROLES.ALL)} />
          <Route path="/salary" element={protect(<SalaryManagement />, ["admin"])} />
          <Route path="/payroll" element={protect(<Payroll />, ["admin"])} />
          <Route path="/hotel/*" element={protect(<Hotel />, ROLES.HOTEL)} />
          <Route path="/accounts" element={protect(<Accounts />, ROLES.ACCOUNTS)} />
          <Route
            path="/accounts/bank-reconciliation"
            element={protect(<BankReconciliation />, ROLES.ACCOUNTS)}
          />
          <Route
            path="/accounts/reconciliation-data"
            element={protect(<ReconciliationDataPage />, ROLES.ACCOUNTS)}
          />
          <Route
            path="/accounts/customer-invoices"
            element={protect(<AccountsCustomerInvoices />, ROLES.ACCOUNTS)}
          />
          <Route path="/audit-logs" element={protect(<AuditLogs />, ROLES.AUDIT)} />
          <Route path="/inventory" element={protect(<InventoryHubPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/items" element={protect(<InventoryItemsPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/categories" element={protect(<InventoryCategoriesPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/stock-categories" element={protect(<InventoryStockCategoriesPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/units" element={protect(<InventoryUnitsPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/vendors" element={protect(<InventoryVendorsPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/menu-items" element={protect(<InventoryMenuItemsPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/menu-list" element={protect(<InventoryMenuListPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/purchases" element={protect(<InventoryPurchasesPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/reports" element={protect(<InventoryReportsPage />, ROLES.INVENTORY)} />
          <Route path="/inventory/procurement" element={protect(<Navigate to="/inventory/purchases" replace />, ROLES.INVENTORY)} />
          <Route path="/inventory/masters" element={protect(<InventoryMastersModulePage />, ROLES.INVENTORY)} />
          <Route path="/inventory/recipes" element={protect(<MenuRecipeModulePage />, ROLES.INVENTORY)} />
          <Route path="/inventory/chef-issues" element={protect(<AdminChefIssuePage />, ROLES.CHEF_ISSUE_ADMIN)} />
          <Route path="/chef/inventory" element={protect(<ChefInventoryPage />, ROLES.CHEF_ISSUE_SELF)} />
          <Route path="/housekeeping" element={protect(<Housekeeping />, ROLES.HOUSEKEEPING)} />
          <Route
            path="/housekeeping/notifications"
            element={protect(<HousekeeperNotification />, ROLES.HOUSEKEEPING)}
          />
          <Route path="/banquet" element={protect(<Banquet />, ROLES.BANQUET)} />
          <Route path="/reports" element={protect(<Reports />, ROLES.REPORTS)} />
          <Route path="/assignments" element={protect(<Assignment />, ROLES.ASSIGNMENTS)} />
          <Route
            path="/assignment-notification"
            element={protect(<AssignmentNotification />, ROLES.ASSIGNMENT_NOTIFICATIONS)}
          />
          <Route path="/kitchen" element={protect(<Kitchen />, ROLES.KITCHEN)} />
          <Route path="/waiter-delivery" element={protect(<WaiterDeliveryQueue />, ROLES.RESTAURANT)} />
          <Route path="/user" element={protect(<User />, ROLES.ADMIN_ONLY)} />
          <Route
            path="/employees"
            element={protect(<Employees />, ["admin", "manager", "accountant"])}
          />
          <Route path="/payment-desk" element={protect(<PaymentDesk />, ["admin","manager","receptionist","accountant"])} />
          <Route path="/print" element={protect(<PrintManagement />, ["admin"])} />
          <Route path="/backup-settings" element={protect(<BackupSettings />, ROLES.ADMIN_ONLY)} />
          <Route path="/resort-details" element={protect(<ResortDetails />, ROLES.ADMIN_ONLY)} />
          <Route path="/settings" element={protect(<Settings />, ROLES.ADMIN_ONLY)} />
          <Route path="/invoice/:customerId" element={protect(<CustomerInvoicePage />, ROLES.ALL)} />

          <Route path="/reports/suite" element={protect(<ReportsSuite />, ROLES.REPORTS)} />
          <Route path="/reports/sales" element={protect(<SalesReport />, ROLES.REPORTS)} />
          <Route
            path="/reports/income-exp"
            element={protect(<IncomeExpenditure />, ROLES.REPORTS)}
          />
          <Route path="/reports/daywise" element={protect(<DaywiseCollection />, ROLES.REPORTS)} />
          <Route
            path="/reports/collection"
            element={protect(<CollectionReport />, ROLES.REPORTS)}
          />
          <Route path="/reports/audit" element={protect(<AuditReport />, ROLES.AUDIT)} />

          <Route
            path="/restaurant"
            element={
              <ProtectedRoute allowedRoles={ROLES.RESTAURANT}>
                <Layout setIsAuthenticated={setIsAuthenticated}>
                  <RestaurantProvider>
                    <RestaurantPOS />
                  </RestaurantProvider>
                </Layout>
              </ProtectedRoute>
            }
          >
            <Route index element={<TablePage />} />
            <Route path="token/:table" element={<TokenPage />} />
            <Route path="menu/:table" element={<MenuPage />} />
            <Route path="edit-token/:table" element={<EditToken />} />
            <Route path="payment" element={<Payment />} />
            <Route path="pay-now/:table" element={<PayNowPage />} />
            <Route path="payment-bills" element={<PaymentBills />} />
            <Route path="token-items/:table" element={<TokenItemsPage />} />
            <Route path="room-items" element={<Roomitem />} />
            <Route path="add-menu-item" element={<AddMenuItemPage />} />
            <Route path="notifications" element={<WaiterNotifications />} />
            <Route path="live-board" element={<LiveBoard />} />
          </Route>

          <Route path="*" element={<Navigate to="/404" replace />} />
        </Routes>
      </div>
    </div>
  );
}

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(null); // null = loading, true/false = checked

  useEffect(() => {
    let cancelled = false;

    const verify = async () => {
      try {
        const res = await API.get("/auth/me", { timeout: 5000 });
        if (!cancelled) setIsAuthenticated(isValidSession(res.data));
      } catch {
        if (!cancelled) setIsAuthenticated(false);
      }
    };

    verify();
    return () => { cancelled = true; };
  }, []);

  // When any API call gets 401, the interceptor clears localStorage.
  // Listen for it and update auth state so routes re-evaluate without a page reload.
  useEffect(() => {
    const handleUnauthorized = () => setIsAuthenticated(false);
    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", handleUnauthorized);
  }, []);

  const protect = (element, roles, options = {}) => (
    <ProtectedRoute allowedRoles={roles}>
      <Layout setIsAuthenticated={setIsAuthenticated} fullWidth={options.fullWidth}>
        {element}
      </Layout>
    </ProtectedRoute>
  );

  return (
    <ErrorBoundary>
      <Router>
        <AppRoutes
          isAuthenticated={isAuthenticated}
          setIsAuthenticated={setIsAuthenticated}
          protect={protect}
        />
      </Router>
    </ErrorBoundary>
  );
}

export default App;