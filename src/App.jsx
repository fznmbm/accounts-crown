import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AppProvider } from "./context/AppContext";
import { ConfirmProvider } from "./context/ConfirmContext";
import { NotesProvider } from "./context/NotesContext";
import MonthLock from "./components/MonthLock";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Login from "./pages/Login";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import RoutesPage from "./pages/Routes";
import Invoices from "./pages/Invoices";
import Remittances from "./pages/Remittances";
import Staff from "./pages/Staff";
import Payments from "./pages/Payments";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import Allocations from "./pages/Allocations";
import StaffLedger from "./pages/StaffLedger";
import AuditLog from "./pages/AuditLog";
import Children from "./pages/Children";
import Attendance from "./pages/Attendance";
import HolidayCalendar from "./pages/HolidayCalendar";
import AdminLicences from "./pages/AdminLicences";
import Compliance from "./pages/Compliance";
import BookingRecords from "./pages/BookingRecords";
import Apply from "./pages/Apply";
import Join from "./pages/Join";
import Applications from "./pages/Applications";
import StaffPool from "./pages/StaffPool";
import StaffPortal from "./pages/StaffPortal";
import InvoiceSubmissions from "./pages/InvoiceSubmissions";
import Notes from "./pages/Notes";
import MonthClose from "./pages/MonthClose";
import Expenses from "./pages/Expenses";
import Vat from "./pages/Vat";
import Deadlines from "./pages/Deadlines";
import PayrollHmrc from "./pages/PayrollHmrc";
import HomeMileage from "./pages/HomeMileage";
import AccountantPack from "./pages/AccountantPack";
import AddonGate from "./components/AddonGate";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";

function ProtectedRoutes() {
  const { user } = useAuth();
  if (!user) return <Login />;
  return (
    <ConfirmProvider>
      <AppProvider>
        <MonthLock />
        <NotesProvider>
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="routes" element={<RoutesPage />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="remittances" element={<Remittances />} />
              <Route path="staff" element={<Staff />} />
              <Route path="payments" element={<Payments />} />
              <Route path="reports" element={<Reports />} />
              <Route path="settings" element={<Settings />} />
              <Route path="allocations" element={<Allocations />} />
              <Route path="staff-ledger" element={<StaffLedger />} />
              <Route path="audit" element={<AuditLog />} />
              <Route path="notes" element={<Notes />} />
              <Route path="deadlines" element={<Deadlines />} />
              <Route path="month-close" element={<MonthClose />} />
              <Route
                path="expenses"
                element={
                  <AddonGate feature="accounts">
                    <Expenses />
                  </AddonGate>
                }
              />
              <Route
                path="vat"
                element={
                  <AddonGate feature="accounts">
                    <Vat />
                  </AddonGate>
                }
              />
              <Route
                path="payroll"
                element={
                  <AddonGate feature="accounts">
                    <PayrollHmrc />
                  </AddonGate>
                }
              />
              <Route
                path="home-mileage"
                element={
                  <AddonGate feature="accounts">
                    <HomeMileage />
                  </AddonGate>
                }
              />
              <Route
                path="accountant-pack"
                element={
                  <AddonGate feature="accounts">
                    <AccountantPack />
                  </AddonGate>
                }
              />
              <Route path="routes/:routeId/children" element={<Children />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="holidays" element={<HolidayCalendar />} />
              <Route path="/sys-admin-licences" element={<AdminLicences />} />
              <Route path="compliance" element={<Compliance />} />
              <Route path="booking-records" element={<BookingRecords />} />
              <Route path="staff-pool" element={<StaffPool />} />
              <Route path="applications" element={<Applications />} />
              <Route
                path="invoice-submissions"
                element={<InvoiceSubmissions />}
              />

              <Route
                path="*"
                element={
                  <div className="flex flex-col items-center justify-center h-full text-center p-8">
                    <div className="text-5xl mb-4">🔍</div>
                    <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                      Page not found
                    </h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                      The page you're looking for doesn't exist.
                    </p>
                    <a href="/dashboard" className="btn-primary">
                      Go to Dashboard
                    </a>
                  </div>
                }
              />
            </Route>
          </Routes>
        </NotesProvider>
      </AppProvider>
    </ConfirmProvider>
  );
}

// export default function App() {
//   return (
//     <AuthProvider>
//       <BrowserRouter>
//         <ProtectedRoutes />
//       </BrowserRouter>
//     </AuthProvider>
//   );
// }

export default function App() {
  return (
    <AuthProvider>
      <Toaster
        richColors
        position="bottom-right"
        toastOptions={{ duration: 4000 }}
      />
      <BrowserRouter>
        <Routes>
          <Route path="/apply" element={<Apply />} />
          <Route path="/join" element={<Join />} />
          <Route path="/staff/:token" element={<StaffPortal />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
