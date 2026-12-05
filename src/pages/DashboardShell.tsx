import React, { useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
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
  KeyRound,
  ShieldCheck,
  UserCheck,
  Loader2,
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
import { useStorePermissions } from '../hooks/useStorePermissions';
import { getFirstPermittedPath } from './StaffPortalLogin';

export type PurchaseSubTab = 'new' | 'ledger' | 'vendors' | 'payments' | 'returns';

export interface DashboardShellProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onSignOut: () => Promise<void>;
  onRefreshProfile?: () => Promise<void>;
}

const SALE_PATHS = ['/pos', '/sale-history', '/credit-notes', '/delivery-challans'];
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
    hasPermission,
    logoutStaff,
    switchStaffPin,
  } = useStorePermissions();

  const [switchPinModalOpen, setSwitchPinModalOpen] = useState(false);
  const [switchPinValue, setSwitchPinValue] = useState('');
  const [switchPinError, setSwitchPinError] = useState<string | null>(null);
  const [switchingPin, setSwitchingPin] = useState(false);

  const isSaleActive = SALE_PATHS.includes(pathname);
  const isPurchaseActive = PURCHASE_PATHS.includes(pathname);
  const isProductsActive = PRODUCT_PATHS.includes(pathname);
  const isPosOrCategoriesViewport = pathname === '/pos' || pathname === '/categories';

  // Default landing route for authenticated user
  const defaultRoute =
    !isOwner && staffSession ? getFirstPermittedPath(staffSession) : '/pos';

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

  const handleConfirmSwitchPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = switchPinValue.replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4) {
      setSwitchPinError('Enter a 4-digit cashier PIN.');
      return;
    }
    setSwitchingPin(true);
    setSwitchPinError(null);
    const res = await switchStaffPin(clean, currentUser?.id);
    setSwitchingPin(false);
    if (!res.success) {
      setSwitchPinError(res.error || 'Could not switch cashier.');
      return;
    }
    setSwitchPinModalOpen(false);
    setSwitchPinValue('');
    if (res.session) {
      navigate(getFirstPermittedPath(res.session), { replace: true });
    }
  };

  const activeProfile = editedProfile || userProfile;

  const businessName =
    activeProfile?.business_name ||
    activeProfile?.store_name ||
    currentUser?.user_metadata?.business_name ||
    currentUser?.user_metadata?.store_name ||
    'MITTAL DEPARTMENTAL STORE';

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
      className={`w-full max-w-full overflow-x-hidden bg-[#F4F6F9] text-slate-800 flex flex-col justify-between selection:bg-indigo-500/20 selection:text-indigo-700 ${
        isPosOrCategoriesViewport
          ? 'min-h-dvh flex flex-col md:h-dvh md:overflow-hidden'
          : 'min-h-screen'
      }`}
    >
      {/* ================= 1. CLEAN TOP HEADER ================= */}
      <header className="w-full max-w-full overflow-hidden border-b border-slate-200 bg-white sticky top-0 z-30 md:z-40 px-3 sm:px-6 py-2.5 shadow-xs shrink-0">
        <div className="flex items-center justify-between gap-2 sm:gap-4 min-w-0">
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

          {/* Right: Staff Active Badge + Switch Cashier (PIN) + Sign Out / Clock Out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isOwner && staffSession && (
              <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-[#0D9488] text-[11px] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#0D9488] animate-pulse" />
                <span>
                  Shift Active • {staffSession.staff.full_name} ({staffSession.staff.role_preset})
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setSwitchPinValue('');
                setSwitchPinError(null);
                setSwitchPinModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-xs font-bold text-[#4338CA] transition-colors shadow-2xs"
              title="Switch Cashier via 4-Digit PIN"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Switch Cashier (PIN)</span>
            </button>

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
      <div className="flex-1 flex flex-row relative min-h-0 w-full max-w-full min-w-0 overflow-x-hidden">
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
            className="hidden md:flex items-center justify-center fixed left-0 top-[77px] z-30 rounded-r-xl bg-white border border-l-0 border-slate-300 shadow-md px-1.5 py-2.5 text-slate-700 hover:text-indigo-700 transition-colors"
            title="Expand Navigation Sidebar"
            aria-label="Expand Navigation Sidebar"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        {/* Slim Collapsible Left Vertical Sidebar (176px / w-44 on desktop, collapsible to w-0) */}
        <aside
          className={`
            fixed md:sticky top-0 md:top-[57px] left-0 z-50 md:z-30
            h-screen shrink-0
            bg-white border-r border-slate-200
            flex flex-col justify-between
            transition-all duration-200 ease-in-out
            ${pathname === '/pos' ? 'md:h-full' : 'md:h-[calc(100vh-57px)]'}
            ${isMobileDrawerOpen ? 'translate-x-0 w-56' : '-translate-x-full md:translate-x-0'}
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
          className={`flex-1 w-full min-w-0 max-w-full overflow-x-hidden ${
            isPosOrCategoriesViewport
              ? 'p-2.5 sm:p-3 lg:p-4 md:h-full md:min-h-0 md:overflow-hidden flex flex-col'
              : 'p-3 sm:p-6 lg:p-8 overflow-y-auto'
          }`}
        >
          <Routes>
            <Route path="/" element={<Navigate to={defaultRoute} replace />} />

            {/* Sale Section */}
            <Route
              path="/pos"
              element={renderPermissionGuarded(
                ['pos_billing'],
                <PosBilling
                  currentUser={currentUser}
                  userProfile={activeProfile}
                  onNavigateToProducts={navigateToProducts}
                  onNavigateToSettings={navigateToSettings}
                  isSidebarCollapsed={!isSidebarOpen}
                />
              )}
            />
            <Route
              path="/sale-history"
              element={renderPermissionGuarded(
                ['sales_history'],
                <SalesHistory
                  currentUser={currentUser}
                  userProfile={activeProfile}
                  onNavigateToPos={navigateToPos}
                />
              )}
            />
            <Route
              path="/credit-notes"
              element={renderPermissionGuarded(
                ['sales_credit_notes'],
                <CreditNotes currentUser={currentUser} userProfile={activeProfile} />
              )}
            />
            <Route
              path="/delivery-challans"
              element={renderPermissionGuarded(
                ['sales_delivery_challans'],
                <DeliveryChallans currentUser={currentUser} userProfile={activeProfile} />
              )}
            />

            {/* Purchase Section */}
            <Route
              path="/purchase/new"
              element={renderPermissionGuarded(
                ['purchase_create'],
                <PurchaseBills
                  currentUser={currentUser}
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
                  currentUser={currentUser}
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
                  currentUser={currentUser}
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
                  currentUser={currentUser}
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
                  currentUser={currentUser}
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
                  currentUser={currentUser}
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
                <ProductMaster currentUser={currentUser} onNavigateToPos={navigateToPos} />
              )}
            />
            <Route
              path="/categories"
              element={renderPermissionGuarded(
                ['categories_manage'],
                <ProductCategories
                  currentUser={currentUser}
                  onNavigateToProducts={navigateToProducts}
                  onNavigateToPos={navigateToPos}
                />
              )}
            />

            {/* Owner-Only Staff & Settings */}
            <Route
              path="/staff"
              element={renderOwnerOnly(
                <StaffManagement currentUser={currentUser} isOwner={isOwner} />
              )}
            />
            <Route path="/staff-team" element={<Navigate to="/staff" replace />} />
            <Route
              path="/settings"
              element={renderOwnerOnly(
                <StoreSettings
                  currentUser={currentUser}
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

      {/* Switch Cashier (PIN) Modal */}
      {switchPinModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[110] bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-5 shadow-2xl space-y-4 text-[#0F172A]">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#4338CA]" />
                  <span>Switch Cashier by 4-Digit PIN</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setSwitchPinModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {switchPinError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-[#E11D48]">
                  {switchPinError}
                </div>
              )}
              <form onSubmit={handleConfirmSwitchPin} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Enter Staff 4-Digit PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    required
                    value={switchPinValue}
                    onChange={(e) => {
                      setSwitchPinError(null);
                      setSwitchPinValue(e.target.value.replace(/\D/g, '').slice(0, 4));
                    }}
                    placeholder="••••"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-center text-xl font-mono font-black tracking-[0.5em] text-[#0F172A] focus:outline-none focus:border-[#4338CA] focus:bg-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSwitchPinModalOpen(false)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={switchingPin || switchPinValue.length !== 4}
                    className="px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {switchingPin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Switch &amp; Clock In</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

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
