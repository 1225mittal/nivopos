import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  NavLink,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Store,
  CreditCard,
  Package,
  History,
  Settings,
  LogOut,
  MapPin,
  Receipt,
  FileText,
  Plus,
  Building2,
  RotateCcw,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
  Users,
  Menu,
  X,
  FileMinus2,
  Truck,
  Layers,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { StoreProfile, StaffPermissionKey } from '../types';
import { PosBilling } from './PosBilling';
import { ProductMaster } from './ProductMaster';
import { ProductCategories } from './ProductCategories';
import { SalesHistory } from './SalesHistory';
import { StoreSettings } from './StoreSettings';
import { PurchaseBills } from './PurchaseBills';
import { CreditNotes } from './CreditNotes';
import { DeliveryChallans } from './DeliveryChallans';
import { StaffManagement } from './StaffManagement';
import { StaffHome } from './StaffHome';
import { CreateSaleInvoice } from './CreateSaleInvoice';
import { useStorePermissions } from '../hooks/useStorePermissions';

export type PurchaseSubTab = 'new' | 'ledger' | 'vendors' | 'payments' | 'returns';

export interface DashboardShellProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onSignOut: () => Promise<void>;
  onRefreshProfile?: () => Promise<void>;
}

const SALE_PATHS = ['/pos', '/sales/new', '/sale-history', '/credit-notes', '/delivery-challans'];
const PURCHASE_PATHS = ['/purchase/new', '/purchase/bills', '/vendors', '/payments', '/debit-notes'];
const PRODUCT_PATHS = ['/products', '/categories'];

export const DashboardShell: React.FC<DashboardShellProps> = ({
  currentUser,
  userProfile,
  onSignOut,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;

  const {
    ownerUser,
    isOwner,
    staffSession,
    effectiveStoreId,
    hasPermission,
    logoutStaff,
    setStaffSession,
  } = useStorePermissions();

  const staffRefreshedTokenRef = useRef<string | null>(null);
  useEffect(() => {
    const token = !isOwner ? staffSession?.staffToken : null;
    if (!token || staffRefreshedTokenRef.current === token) return;
    staffRefreshedTokenRef.current = token;

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/staff-auth', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'refresh_session', staffToken: token }),
        });
        const json = await res.json().catch(() => null);
        if (!cancelled && res.ok && json?.success && json?.staff) {
          setStaffSession({
            staff: json.staff,
            storeProfile: json.storeProfile || staffSession!.storeProfile,
            staffToken: token,
            loggedInAt: staffSession!.loggedInAt,
            attendance: json.attendance ?? staffSession!.attendance ?? null,
          });
        } else if (!cancelled && (res.status === 401 || res.status === 403)) {
          setStaffSession(null);
        }
      } catch (err) {
        console.warn('[DashboardShell] Staff session refresh note:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOwner, staffSession, setStaffSession]);

  const effectiveUser = useMemo(() => {
    const sid = effectiveStoreId || currentUser?.id;
    if (!sid) return currentUser;
    return currentUser?.id === sid ? currentUser : { ...(currentUser || {}), id: sid };
  }, [effectiveStoreId, currentUser]);

  const isSaleActive = SALE_PATHS.includes(pathname);
  const isPurchaseActive = PURCHASE_PATHS.includes(pathname);
  const isProductsActive = PRODUCT_PATHS.includes(pathname);
  const isPosOrCategoriesViewport = pathname === '/pos' || pathname === '/categories';

  // Default landing route for authenticated user
  const defaultRoute =
    !isOwner && staffSession ? '/home' : '/pos';

  // Accordion state derived cleanly from URL + user toggles
  const [isSaleExpanded, setIsSaleExpanded] = useState<boolean>(true);
  const [isPurchaseExpanded, setIsPurchaseExpanded] = useState<boolean>(() =>
    PURCHASE_PATHS.includes(window.location.pathname)
  );
  const [isProductsExpanded, setIsProductsExpanded] = useState<boolean>(() =>
    PRODUCT_PATHS.includes(window.location.pathname)
  );

  useEffect(() => {
    if (isSaleActive) setIsSaleExpanded(true);
    if (isPurchaseActive) setIsPurchaseExpanded(true);
    if (isProductsActive) setIsProductsExpanded(true);
  }, [isSaleActive, isPurchaseActive, isProductsActive]);

  // Persist collapsed sidebar state in localStorage ('nivo_sidebar_collapsed')
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nivo_sidebar_collapsed') !== 'true';
    } catch {
      return true;
    }
  });
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [editedProfile, setEditedProfile] = useState<StoreProfile | null>(null);

  const toggleDesktopSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nivo_sidebar_collapsed', next ? 'false' : 'true');
      } catch {}
      return next;
    });
  }, []);

  const activeProfile =
    editedProfile ||
    (!isOwner && staffSession?.storeProfile ? staffSession.storeProfile : userProfile);

  const rawStoreName =
    activeProfile?.business_name ||
    activeProfile?.store_name ||
    currentUser?.user_metadata?.business_name ||
    currentUser?.user_metadata?.store_name ||
    '';

  const businessName =
    rawStoreName && rawStoreName.toLowerCase() !== 'nivo pos store'
      ? rawStoreName
      : activeProfile?.owner_name || activeProfile?.full_name || rawStoreName || 'MITTAL DEPARTMENTAL STORE';

  const city = activeProfile?.city || currentUser?.user_metadata?.city || 'India';
  const planName = activeProfile?.plan_name || 'Launch Beta (All Modules)';

  const navigateToProducts = useCallback(() => {
    navigate('/products');
    setIsMobileDrawerOpen(false);
  }, [navigate]);

  const navigateToSettings = useCallback(() => {
    navigate('/settings');
    setIsMobileDrawerOpen(false);
  }, [navigate]);

  const navigateToPos = useCallback(() => {
    navigate('/pos');
    setIsMobileDrawerOpen(false);
  }, [navigate]);

  const handlePurchaseSubTabNavigation = useCallback(
    (tab: string) => {
      if (tab === 'new' || tab === 'new-purchase') navigate('/purchase/new');
      else if (tab === 'ledger') navigate('/purchase/bills');
      else if (tab === 'vendors') {
        if (pathname !== '/suppliers') navigate('/vendors');
      } else if (tab === 'payments') navigate('/payments');
      else if (tab === 'returns' || tab === 'debit-note') navigate('/debit-notes');
    },
    [navigate, pathname]
  );

  const closeMobileDrawer = () => setIsMobileDrawerOpen(false);

  const renderPermissionGuarded = (
    requiredAny: StaffPermissionKey[],
    element: React.ReactElement
  ) => {
    if (isOwner) return element;
    const allowed = requiredAny.some((k) => hasPermission(k));
    if (!allowed) {
      return <Navigate to={defaultRoute} replace />;
    }
    return element;
  };

  const renderOwnerOnly = (element: React.ReactElement) => {
    if (!isOwner) {
      return <Navigate to={defaultRoute} replace />;
    }
    return element;
  };

  const navLinkSubClass = ({ isActive }: { isActive: boolean }) =>
    `w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all text-left ${
      isActive
        ? 'bg-[#4338CA] text-white shadow-xs'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
    }`;

  const navLinkCompactSubClass = ({ isActive }: { isActive: boolean }) =>
    `w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
      isActive
        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
    }`;

  const navLinkTopClass = ({ isActive }: { isActive: boolean }) =>
    `w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
      isActive
        ? 'bg-[#4338CA] text-white shadow-xs'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
    }`;

  return (
    <div
      className={`w-full max-w-full overflow-x-clip bg-[#F4F6F9] text-slate-800 flex flex-col justify-between selection:bg-indigo-500/20 selection:text-indigo-700 ${
        isPosOrCategoriesViewport
          ? 'min-h-dvh flex flex-col md:h-dvh md:overflow-hidden'
          : 'min-h-screen'
      }`}
    >
      {/* ================= 1. CLEAN STICKY TOP HEADER ================= */}
      <header className="sticky top-0 z-30 w-full max-w-full bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-6 py-2 min-h-[56px] flex items-center shadow-xs shrink-0">
        <div className="w-full flex items-center justify-between gap-2 sm:gap-4 min-w-0 flex-nowrap">
          {/* Left: Mobile/Desktop Sidebar Toggle + Store Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768) {
                  setIsMobileDrawerOpen((prev) => !prev);
                } else {
                  toggleDesktopSidebar();
                }
              }}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors shrink-0"
              title="Toggle Sidebar"
              aria-label="Toggle Navigation Sidebar"
            >
              <Menu className="w-4 h-4 sm:w-5 sm:h-5 text-slate-700" />
            </button>

            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shadow-xs shrink-0">
                <Store className="w-4 h-4 sm:w-5 sm:h-5 text-[#4338CA]" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="text-xs sm:text-sm md:text-base font-bold text-[#0F172A] tracking-tight leading-tight truncate uppercase">
                    {businessName}
                  </h1>
                  <span className="hidden sm:inline-block text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 font-mono shrink-0">
                    {planName}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 truncate">
                  <MapPin className="w-3 h-3 text-[#0D9488] shrink-0" />
                  <span className="truncate">{city}</span>
                  {activeProfile?.gstin && (
                    <span className="hidden md:inline-block text-slate-400 font-mono truncate">
                      • GST: {activeProfile.gstin}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Staff Active Badge + Sign Out / Clock Out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isOwner && staffSession && (
              <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-[#0D9488] text-[11px] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#0D9488] animate-pulse" />
                <span>
                  Shift Active • {staffSession.staff.full_name} ({staffSession.staff.role_preset})
                </span>
              </span>
            )}

            {!isOwner && staffSession ? (
              <button
                type="button"
                onClick={() => void logoutStaff()}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-[#E11D48] transition-colors shadow-xs"
                title="Clock Out & Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {ownerUser ? 'Clock Out to Owner' : 'Clock Out & Sign Out'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSignOut()}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-xs font-semibold text-slate-700 hover:text-rose-600 transition-colors shadow-xs"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ================= 2. WORKSPACE LAYOUT (SIDEBAR + CONTENT) ================= */}
      <div className="flex-1 flex flex-row relative min-h-0 w-full max-w-full min-w-0 overflow-x-clip">
        {/* Mobile Backdrop Overlay */}
        {isMobileDrawerOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-600/30 backdrop-blur-xs md:hidden"
            onClick={closeMobileDrawer}
          />
        )}

        {/* Floating Expand Sidebar Button pinned to far-left edge when collapsed on desktop */}
        {!isSidebarOpen && (
          <button
            type="button"
            onClick={toggleDesktopSidebar}
            className="hidden md:flex items-center justify-center fixed left-0 top-[76px] z-20 rounded-r-xl bg-white border border-l-0 border-slate-300 shadow-md px-1.5 py-2.5 text-slate-700 hover:text-indigo-700 transition-colors"
            title="Expand Navigation Sidebar"
            aria-label="Expand Navigation Sidebar"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        {/* Slim Collapsible Left Vertical Sidebar (176px / w-44 on desktop, collapsible to w-0) */}
        <aside
          className={`
            fixed md:sticky top-0 md:top-[56px] left-0 z-40 md:z-20
            h-dvh shrink-0
            bg-white border-r border-slate-200
            flex flex-col justify-between
            transition-all duration-200 ease-in-out
            ${pathname === '/pos' ? 'md:h-full' : 'md:h-[calc(100vh-56px)]'}
            ${isMobileDrawerOpen ? 'translate-x-0 w-56 shadow-2xl' : '-translate-x-full md:translate-x-0'}
            ${isSidebarOpen ? 'md:w-44' : 'md:w-0 md:overflow-hidden md:border-r-0'}
          `}
        >
          {/* High-contrast Circular Toggle Arrow pinned on right vertical edge when expanded */}
          {isSidebarOpen && (
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              className="hidden md:flex items-center justify-center w-7 h-7 rounded-full bg-white border border-slate-300 shadow-md text-slate-700 hover:text-indigo-700 absolute -right-3.5 top-5 z-30 transition-colors"
              title="Collapse Navigation Sidebar"
              aria-label="Collapse Navigation Sidebar"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          {/* Menu Links (URL Route Driven via <NavLink>) */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {/* Mobile-only close button */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 md:hidden">
              <span className="text-xs font-bold text-[#0F172A]">Menu</span>
              <button
                type="button"
                onClick={closeMobileDrawer}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isOwner && staffSession && (
              <div className="lg:hidden px-2.5 py-2 mb-1.5 rounded-xl bg-teal-50 border border-teal-200 text-[#0D9488] text-[10px] font-bold flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {staffSession.staff.full_name} ({staffSession.staff.role_preset})
                </span>
              </div>
            )}

            {/* 0. Staff Home: My Profile & Shift (very first item above Sale -> POS) */}
            {!isOwner && staffSession && (
              <NavLink to="/home" onClick={closeMobileDrawer} className={navLinkTopClass}>
                <UserCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">My Profile &amp; Shift</span>
              </NavLink>
            )}

            {/* 1. Expandable Sale Parent */}
            {(hasPermission('pos_billing') ||
              hasPermission('sales_history') ||
              hasPermission('sales_credit_notes') ||
              hasPermission('sales_delivery_challans')) && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (!isSaleActive) {
                      const firstSalePath = hasPermission('pos_billing')
                        ? '/pos'
                        : hasPermission('sales_history')
                          ? '/sale-history'
                          : hasPermission('sales_credit_notes')
                            ? '/credit-notes'
                            : '/delivery-challans';
                      navigate(firstSalePath);
                      setIsSaleExpanded(true);
                      closeMobileDrawer();
                    } else {
                      setIsSaleExpanded((prev) => !prev);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
                    isSaleActive
                      ? 'bg-indigo-50 text-[#4338CA] border border-indigo-100/80 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShoppingBag className="w-4 h-4 text-[#4338CA] shrink-0" />
                    <span className="truncate">Sale</span>
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isSaleExpanded ? 'rotate-180 text-[#4338CA]' : ''
                    }`}
                  />
                </button>

                {isSaleExpanded && (
                  <div className="ml-3 pl-2.5 my-1 space-y-0.5 border-l-2 border-indigo-200">
                    {hasPermission('pos_billing') && (
                      <NavLink to="/pos" onClick={closeMobileDrawer} className={navLinkSubClass}>
                        <CreditCard className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">POS</span>
                      </NavLink>
                    )}

                    {hasPermission('pos_billing') && (
                      <NavLink
                        to="/sales/new"
                        onClick={closeMobileDrawer}
                        className={navLinkSubClass}
                      >
                        <Receipt className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Sales Invoice</span>
                      </NavLink>
                    )}

                    {hasPermission('sales_history') && (
                      <NavLink
                        to="/sale-history"
                        onClick={closeMobileDrawer}
                        className={navLinkSubClass}
                      >
                        <History className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Sale History</span>
                      </NavLink>
                    )}

                    {hasPermission('sales_credit_notes') && (
                      <NavLink
                        to="/credit-notes"
                        onClick={closeMobileDrawer}
                        className={navLinkSubClass}
                      >
                        <FileMinus2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Credit Notes</span>
                      </NavLink>
                    )}

                    {hasPermission('sales_delivery_challans') && (
                      <NavLink
                        to="/delivery-challans"
                        onClick={closeMobileDrawer}
                        className={navLinkSubClass}
                      >
                        <Truck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Delivery Challans</span>
                      </NavLink>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 2. Purchase Expandable Accordion */}
            {(hasPermission('purchase_create') ||
              hasPermission('suppliers_manage') ||
              hasPermission('purchase_payments')) && (
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isPurchaseActive) {
                      const firstPurchasePath = hasPermission('purchase_create')
                        ? '/purchase/new'
                        : hasPermission('suppliers_manage')
                          ? '/vendors'
                          : '/payments';
                      navigate(firstPurchasePath);
                      setIsPurchaseExpanded(true);
                      closeMobileDrawer();
                    } else {
                      setIsPurchaseExpanded((prev) => !prev);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
                    isPurchaseActive
                      ? 'bg-indigo-50 text-[#4338CA] border border-indigo-100/80 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Receipt className="w-4 h-4 text-[#4338CA] shrink-0" />
                    <span className="truncate">Purchase</span>
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isPurchaseExpanded ? 'rotate-180 text-[#4338CA]' : ''
                    }`}
                  />
                </button>

                {isPurchaseExpanded && (
                  <div className="ml-3 pl-2.5 my-1 space-y-0.5 border-l-2 border-indigo-200">
                    {hasPermission('purchase_create') && (
                      <>
                        <NavLink
                          to="/purchase/new"
                          onClick={closeMobileDrawer}
                          className={navLinkCompactSubClass}
                        >
                          <Plus className="w-3 h-3 shrink-0" />
                          <span className="truncate">New Purchase</span>
                        </NavLink>

                        <NavLink
                          to="/purchase/bills"
                          onClick={closeMobileDrawer}
                          className={navLinkCompactSubClass}
                        >
                          <FileText className="w-3 h-3 shrink-0" />
                          <span className="truncate">Bills Ledger</span>
                        </NavLink>
                      </>
                    )}

                    {hasPermission('suppliers_manage') && (
                      <NavLink
                        to="/vendors"
                        onClick={closeMobileDrawer}
                        className={navLinkCompactSubClass}
                      >
                        <Building2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">Vendors</span>
                      </NavLink>
                    )}

                    {hasPermission('purchase_payments') && (
                      <NavLink
                        to="/payments"
                        onClick={closeMobileDrawer}
                        className={navLinkCompactSubClass}
                      >
                        <CreditCard className="w-3 h-3 shrink-0" />
                        <span className="truncate">Payments</span>
                      </NavLink>
                    )}

                    {hasPermission('purchase_create') && (
                      <NavLink
                        to="/debit-notes"
                        onClick={closeMobileDrawer}
                        className={navLinkCompactSubClass}
                      >
                        <RotateCcw className="w-3 h-3 shrink-0" />
                        <span className="truncate">Debit Notes</span>
                      </NavLink>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 3. Expandable Products Accordion */}
            {(hasPermission('products_view') ||
              hasPermission('products_edit') ||
              hasPermission('categories_manage')) && (
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isProductsActive) {
                      navigate(
                        hasPermission('products_view') || hasPermission('products_edit')
                          ? '/products'
                          : '/categories'
                      );
                      setIsProductsExpanded(true);
                      closeMobileDrawer();
                    } else {
                      setIsProductsExpanded((prev) => !prev);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
                    isProductsActive
                      ? 'bg-indigo-50 text-[#4338CA] border border-indigo-100/80 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Package className="w-4 h-4 text-[#4338CA] shrink-0" />
                    <span className="truncate">Products</span>
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isProductsExpanded ? 'rotate-180 text-[#4338CA]' : ''
                    }`}
                  />
                </button>

                {isProductsExpanded && (
                  <div className="ml-3 pl-2.5 my-1 space-y-0.5 border-l-2 border-indigo-200">
                    {(hasPermission('products_view') || hasPermission('products_edit')) && (
                      <NavLink
                        to="/products"
                        onClick={closeMobileDrawer}
                        className={navLinkCompactSubClass}
                      >
                        <Package className="w-3 h-3 shrink-0" />
                        <span className="truncate">All Products</span>
                      </NavLink>
                    )}

                    {hasPermission('categories_manage') && (
                      <NavLink
                        to="/categories"
                        onClick={closeMobileDrawer}
                        className={navLinkCompactSubClass}
                      >
                        <Layers className="w-3 h-3 shrink-0" />
                        <span className="truncate">Categories</span>
                      </NavLink>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4. Suppliers */}
            {hasPermission('suppliers_manage') && (
              <NavLink to="/suppliers" onClick={closeMobileDrawer} className={navLinkTopClass}>
                <Users className="w-4 h-4 shrink-0" />
                <span className="truncate">Suppliers</span>
              </NavLink>
            )}

            {/* 5. Owner-Only Staff Management (/staff) */}
            {isOwner && (
              <NavLink to="/staff" onClick={closeMobileDrawer} className={navLinkTopClass}>
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">Staff</span>
              </NavLink>
            )}
          </div>

          {/* Bottom Section: Settings/Profile (Owner Only) & Status Pill */}
          <div className="p-2 border-t border-slate-200 space-y-2 bg-white">
            {isOwner && (
              <NavLink to="/settings" onClick={closeMobileDrawer} className={navLinkTopClass}>
                <Settings className="w-4 h-4 shrink-0" />
                <span className="truncate">Settings / Profile</span>
              </NavLink>
            )}

            <div className="p-2 border border-slate-200 bg-slate-50/70 rounded-xl">
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-700">
                <span className="truncate">Nivo POS</span>
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-teal-50 text-[#0D9488] border border-teal-200 font-mono shrink-0">
                  Live
                </span>
              </div>
              <p className="text-[9px] text-slate-400 mt-0.5 font-mono truncate">
                Store Multi-Tenant
              </p>
            </div>
          </div>
        </aside>

        {/* ================= 3. MAIN ACTIVE VIEW (URL ROUTER) ================= */}
        <main
          className={`flex-1 w-full min-w-0 max-w-full overflow-x-clip ${
            isPosOrCategoriesViewport
              ? 'p-2.5 sm:p-3 lg:p-4 md:h-full md:min-h-0 md:overflow-hidden flex flex-col'
              : 'p-3 sm:p-6 lg:p-8'
          }`}
        >
          <Routes>
            <Route
              path="/"
              element={
                !isOwner && staffSession ? (
                  <StaffHome onNavigateToPos={navigateToPos} />
                ) : (
                  <Navigate to={defaultRoute} replace />
                )
              }
            />
            <Route
              path="/home"
              element={
                !isOwner && staffSession ? (
                  <StaffHome onNavigateToPos={navigateToPos} />
                ) : (
                  <Navigate to={defaultRoute} replace />
                )
              }
            />

            {/* Sale Section */}
            <Route
              path="/pos"
              element={renderPermissionGuarded(
                ['pos_billing'],
                <PosBilling
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  onNavigateToSettings={navigateToSettings}
                  isSidebarCollapsed={!isSidebarOpen}
                />
              )}
            />
            <Route
              path="/sales/new"
              element={renderPermissionGuarded(
                ['pos_billing'],
                <CreateSaleInvoice
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  onNavigateToSettings={navigateToSettings}
                />
              )}
            />
            <Route
              path="/sale-history"
              element={renderPermissionGuarded(
                ['sales_history'],
                <SalesHistory
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToPos={navigateToPos}
                />
              )}
            />
            <Route
              path="/credit-notes"
              element={renderPermissionGuarded(
                ['sales_credit_notes'],
                <CreditNotes currentUser={effectiveUser} userProfile={activeProfile} />
              )}
            />
            <Route
              path="/delivery-challans"
              element={renderPermissionGuarded(
                ['sales_delivery_challans'],
                <DeliveryChallans currentUser={effectiveUser} userProfile={activeProfile} />
              )}
            />

            {/* Purchase Section */}
            <Route
              path="/purchase/new"
              element={renderPermissionGuarded(
                ['purchase_create'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="new"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />
            <Route
              path="/purchase/bills"
              element={renderPermissionGuarded(
                ['purchase_create'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="ledger"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />
            <Route
              path="/vendors"
              element={renderPermissionGuarded(
                ['suppliers_manage'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="vendors"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />
            <Route
              path="/suppliers"
              element={renderPermissionGuarded(
                ['suppliers_manage'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="vendors"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />
            <Route
              path="/payments"
              element={renderPermissionGuarded(
                ['purchase_payments'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="payments"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />
            <Route
              path="/debit-notes"
              element={renderPermissionGuarded(
                ['purchase_create'],
                <PurchaseBills
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  activeSubTab="returns"
                  onSelectSubTab={handlePurchaseSubTabNavigation}
                />
              )}
            />

            {/* Products Section */}
            <Route
              path="/products"
              element={renderPermissionGuarded(
                ['products_view', 'products_edit'],
                <ProductMaster currentUser={effectiveUser} onNavigateToPos={navigateToPos} />
              )}
            />
            <Route
              path="/categories"
              element={renderPermissionGuarded(
                ['categories_manage'],
                <ProductCategories
                  currentUser={effectiveUser}
                  onNavigateToProducts={navigateToProducts}
                  onNavigateToPos={navigateToPos}
                />
              )}
            />

            {/* Owner-Only Staff & Settings */}
            <Route
              path="/staff"
              element={renderOwnerOnly(
                <StaffManagement currentUser={effectiveUser} isOwner={isOwner} />
              )}
            />
            <Route path="/staff-team" element={<Navigate to="/staff" replace />} />
            <Route
              path="/settings"
              element={renderOwnerOnly(
                <StoreSettings
                  currentUser={effectiveUser}
                  userProfile={activeProfile}
                  onProfileUpdated={(updated) => setEditedProfile(updated)}
                />
              )}
            />

            {/* Fallback Redirect */}
            <Route path="*" element={<Navigate to={defaultRoute} replace />} />
          </Routes>
        </main>
      </div>

      {/* ================= FOOTER ================= */}
      <footer
        className={`w-full max-w-full border-t border-slate-200 bg-white py-3 px-3 text-center text-[11px] text-slate-500 shrink-0 ${
          isPosOrCategoriesViewport ? 'md:hidden' : ''
        }`}
      >
        Nivo POS • Module 3 (Counter POS Billing, Product Master &amp; Sales History) • Multi-Tenant Active
      </footer>
    </div>
  );
};
