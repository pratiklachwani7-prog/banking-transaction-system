import {
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { useSession } from "./session";
import { Loading, Notice } from "./components";
import Auth from "./pages/Auth";
import Overview from "./pages/Overview";
import Account from "./pages/Account";
import Transfer from "./pages/Transfer";
import Transaction from "./pages/Transaction";
import Admin from "./pages/Admin";
function Shell() {
  const { user, loading, error, logout, refresh } = useSession(),
    location = useLocation();
  if (loading)
    return (
      <div className="session-loading">
        <Loading />
      </div>
    );
  if (!user) {
    if (error)
      return (
        <div className="session-loading">
          <Notice>{error}</Notice>
          <button className="button secondary" onClick={() => void refresh()}>
            Retry session check
          </button>
        </div>
      );
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand">
          <span className="brand-mark">a</span>Aster<span>Ledger</span>
        </NavLink>
        <p className="nav-label">YOUR WORKSPACE</p>
        <nav aria-label="Main navigation">
          <NavLink to="/" end>
            <span>▦</span>Overview
          </NavLink>
          <NavLink to="/transfer">
            <span>▥</span>Make a transfer
          </NavLink>
          {user.systemUser && (
            <NavLink to="/admin">
              <span>◇</span>System operations
            </NavLink>
          )}
        </nav>
        <div className="sidebar-note">
          <span className="shield">◇</span>
          <strong>Clarity in every entry.</strong>
          <p>Fictional INR, backed by a paired, immutable financial record.</p>
        </div>
        <div className="sidebar-bottom">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{user.name}</strong>
            <small>
              {user.systemUser ? "System operator" : "Customer workspace"}
            </small>
          </div>
          <button
            className="signout"
            onClick={() => void logout()}
            aria-label="Sign out"
          >
            Sign out
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            <span className="topbar-section">Banking workspace</span>
            <span className="environment">Fictional simulation</span>
          </div>
          <span className="topbar-profile">
            {user.systemUser ? "SYSTEM ACCESS" : "CUSTOMER ACCESS"}
          </span>
        </header>
        <main className="main-content">
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>Aster Ledger</span>
          <span>Educational banking simulation · No real funds</span>
        </footer>
      </div>
    </div>
  );
}
function AdminGuard() {
  const { user } = useSession();
  return user?.systemUser ? (
    <Admin />
  ) : (
    <Notice>
      System permission is required. This route does not grant administrative
      access.
    </Notice>
  );
}
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Auth />} />
      <Route path="/register" element={<Auth register />} />
      <Route element={<Shell />}>
        <Route path="/" element={<Overview />} />
        <Route path="/accounts/:accountId" element={<Account />} />
        <Route path="/transfer" element={<Transfer />} />
        <Route path="/transactions/:transactionId" element={<Transaction />} />
        <Route path="/admin" element={<AdminGuard />} />
        <Route
          path="*"
          element={
            <Notice>
              This page was not found. Use the workspace navigation.
            </Notice>
          }
        />
      </Route>
    </Routes>
  );
}
