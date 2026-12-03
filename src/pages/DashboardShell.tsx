import React, { useState, useCallback, useEffect } from 'react';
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
} from 'lucide-react';
import { StoreProfile, ActiveTab } from '../types';
import { PosBilling } from './PosBilling';
import { ProductMaster } from './ProductMaster';
import { ProductCategories } from './ProductCategories';
import { SalesHistory } from './SalesHistory';
import { StoreSettings } from './StoreSettings';
import { PurchaseBills } from './PurchaseBills';
import { CreditNotes } from './CreditNotes';
import { DeliveryChallans } from './DeliveryChallans';

export type PurchaseSubTab = 'new' | 'ledger' | 'vendors' | 'payments' | 'returns';

export interface DashboardShellProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onSignOut: () => Promise<void>;
  onRefreshProfile?: () => Promise<void>;
  initialTab?: ActiveTab;
  initialPurchaseSubTab?: PurchaseSubTab;
  activeTab?: ActiveTab;
  onTabChange?: (tab: ActiveTab) => void;
  activePurchaseSubTab?: PurchaseSubTab;
  onPurchaseSubTabChange?: (subTab: PurchaseSubTab) => void;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  currentUser,
  userProfile,
  onSignOut,
  initialTab = 'pos',
  initialPurchaseSubTab = 'new',
  activeTab: controlledActiveTab,
  onTabChange,
  activePurchaseSubTab: controlledPurchaseSubTab,
  onPurchaseSubTabChange,
}) => {
  const getStoredActiveTab = (): ActiveTab => {
    try {
      const path = window.location.pathname;
      if (path === '/credit-notes') return 'credit-notes';
      if (path === '/delivery-challans') return 'delivery-challans';
      if (path === '/categories') return 'categories';
      const stored = localStorage.getItem('nivopos_active_tab');
      if (
        stored &&
        [
          'pos',
          'products',
          'categories',
          'purchase-bills',
          'purchases',
          'sales',
          'credit-notes',
          'delivery-challans',
          'settings',
        ].includes(stored)
      ) {
        return stored as ActiveTab;
      }
    } catch {}
    return controlledActiveTab || initialTab;
  };

  const getStoredPurchaseSubTab = (): PurchaseSubTab => {
    try {
      const stored = localStorage.getItem('nivopos_purchase_subtab');
      if (stored && ['new', 'ledger', 'vendors', 'payments', 'returns'].includes(stored)) {
        return stored as PurchaseSubTab;
      }
    } catch {}
    return controlledPurchaseSubTab || initialPurchaseSubTab;
  };

  const [internalActiveTab, setInternalActiveTab] = useState<ActiveTab>(getStoredActiveTab);
  const [internalPurchaseSubTab, setInternalPurchaseSubTab] = useState<PurchaseSubTab>(getStoredPurchaseSubTab);

  const activeTab = controlledActiveTab !== undefined ? controlledActiveTab : internalActiveTab;
  const activePurchaseSubTab = controlledPurchaseSubTab !== undefined ? controlledPurchaseSubTab : internalPurchaseSubTab;

  const setActiveTab = (tab: ActiveTab) => {
    setInternalActiveTab(tab);
    onTabChange?.(tab);
    try {
      localStorage.setItem('nivopos_active_tab', tab);
    } catch {}
  };

  const setActivePurchaseSubTab = (subTab: PurchaseSubTab) => {
    setInternalPurchaseSubTab(subTab);
    onPurchaseSubTabChange?.(subTab);
    try {
      localStorage.setItem('nivopos_purchase_subtab', subTab);
    } catch {}
  };

  const isPurchaseTab = (tab: string) => tab === 'purchases' || tab === 'purchase-bills';
  const isProductsTab = (tab: string) => tab === 'products' || tab === 'categories';
  const isSaleTab = (tab: string) =>
    tab === 'pos' ||
    tab === 'sales' ||
    tab === 'credit-notes' ||
    tab === 'delivery-challans';
  const isPurchaseActive = isPurchaseTab(activeTab);
  const isProductsActive = isProductsTab(activeTab);
  const isSaleActive = isSaleTab(activeTab);

  // Sale section is expanded by default
  const [isSaleExpanded, setIsSaleExpanded] = useState<boolean>(true);

  // If the restored activeTab is 'products' or 'categories', keep Products expanded on reload
  const [isProductsExpanded, setIsProductsExpanded] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('nivopos_active_tab') || controlledActiveTab || initialTab;
      return isProductsTab(stored);
    } catch {
      return isProductsTab(controlledActiveTab || initialTab);
    }
  });

  // If the restored activeTab is 'purchases' (or 'purchase-bills'), keep the Purchase dropdown expanded on reload
  const [isPurchaseExpanded, setIsPurchaseExpanded] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('nivopos_active_tab') || controlledActiveTab || initialTab;
      return isPurchaseTab(stored);
    } catch {
      return isPurchaseTab(controlledActiveTab || initialTab);
    }
  });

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

  // Auto-expand Sale, Purchase, or Products accordion when activeTab changes into it
  useEffect(() => {
    if (isSaleTab(activeTab)) {
      setIsSaleExpanded(true);
    }
    if (isPurchaseTab(activeTab)) {
      setIsPurchaseExpanded(true);
    }
    if (isProductsTab(activeTab)) {
      setIsProductsExpanded(true);
    }
  }, [activeTab]);

  // Derive active profile directly without runaway useEffect syncing
  const activeProfile = editedProfile || userProfile;

  const businessName =
    activeProfile?.business_name ||
    activeProfile?.store_name ||
    currentUser?.user_metadata?.business_name ||
    currentUser?.user_metadata?.store_name ||
    'MITTAL DEPARTMENTAL STORE';

  const city =
    activeProfile?.city ||
    currentUser?.user_metadata?.city ||
    'India';

  const planName = activeProfile?.plan_name || 'Launch Beta (All Modules)';

  // Memoized navigation callbacks to prevent downstream re-renders
  const navigateToProducts = useCallback(() => {
    setActiveTab('products');
    setIsMobileDrawerOpen(false);
  }, []);

  const navigateToSettings = useCallback(() => {
    setActiveTab('settings');
    setIsMobileDrawerOpen(false);
  }, []);

  const navigateToPos = useCallback(() => {
    setActiveTab('pos');
    setIsMobileDrawerOpen(false);
  }, []);

  const handlePurchaseSubTabSelect = (subTab: PurchaseSubTab) => {
    setActiveTab('purchases');
    setActivePurchaseSubTab(subTab);
    setIsPurchaseExpanded(true);
    setIsMobileDrawerOpen(false);
  };

  return (
    <div
      className={`w-full max-w-full overflow-x-hidden bg-[#F4F6F9] text-slate-800 flex flex-col justify-between selection:bg-indigo-500/20 selection:text-indigo-700 ${
        activeTab === 'pos' || activeTab === 'categories'
          ? 'min-h-dvh flex flex-col md:h-dvh md:overflow-hidden'
          : 'min-h-screen'
      }`}
    >
      {/* ================= 1. CLEAN TOP HEADER ================= */}
      <header className="w-full max-w-full overflow-hidden border-b border-slate-200 bg-white sticky top-0 z-30 md:z-40 px-3 sm:px-6 py-2.5 shadow-xs shrink-0">
        <div className="flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {/* Left: Mobile/Desktop Sidebar Toggle + Store Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            {/* Sidebar Collapse Toggle Button */}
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

            {/* Store Logo & Store Name */}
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
                <p className="text-[10px] sm:text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate min-w-0">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">{city}</span>
                  <span className="shrink-0">•</span>
                  <span className="text-[#0D9488] font-mono font-medium shrink-0">nivopos.in</span>
                </p>
              </div>
            </div>
          </div>

          {/* Right: Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSignOut()}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-xs font-semibold text-slate-700 hover:text-rose-600 transition-colors shadow-xs"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* ================= 2. WORKSPACE LAYOUT (SIDEBAR + CONTENT) ================= */}
      <div className="flex-1 flex flex-row relative min-h-0 w-full max-w-full min-w-0 overflow-x-hidden">
        {/* Mobile Backdrop Overlay */}
        {isMobileDrawerOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-600/30 backdrop-blur-xs md:hidden"
            onClick={() => setIsMobileDrawerOpen(false)}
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
            ${activeTab === 'pos' ? 'md:h-full' : 'md:h-[calc(100vh-57px)]'}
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

          {/* Top Section: Restructured Navigation Tree */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {/* Mobile-only close button */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 md:hidden">
              <span className="text-xs font-bold text-[#0F172A]">Menu</span>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Expandable Sale Parent (POS + Sale History) */}
            <div>
              <button
                type="button"
                onClick={() => {
                  if (!isSaleActive) {
                    setActiveTab('pos');
                    setIsSaleExpanded(true);
                    setIsMobileDrawerOpen(false);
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
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('pos');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all text-left ${
                      activeTab === 'pos'
                        ? 'bg-[#4338CA] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">POS</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('sales');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all text-left ${
                      activeTab === 'sales'
                        ? 'bg-[#4338CA] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Sale History</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('credit-notes');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all text-left ${
                      activeTab === 'credit-notes'
                        ? 'bg-[#4338CA] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <FileMinus2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Credit Notes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('delivery-challans');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all text-left ${
                      activeTab === 'delivery-challans'
                        ? 'bg-[#4338CA] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Delivery Challans</span>
                  </button>
                </div>
              )}
            </div>

            {/* 2. Purchase Expandable Accordion */}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => {
                  if (!isPurchaseActive) {
                    setActiveTab('purchases');
                    setIsPurchaseExpanded(true);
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
                  <button
                    type="button"
                    onClick={() => handlePurchaseSubTabSelect('new')}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      isPurchaseActive && activePurchaseSubTab === 'new'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Plus className="w-3 h-3 shrink-0" />
                    <span className="truncate">New Purchase</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePurchaseSubTabSelect('ledger')}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      isPurchaseActive && activePurchaseSubTab === 'ledger'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <FileText className="w-3 h-3 shrink-0" />
                    <span className="truncate">Bills Ledger</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePurchaseSubTabSelect('vendors')}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      isPurchaseActive && activePurchaseSubTab === 'vendors'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">Vendors</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePurchaseSubTabSelect('payments')}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      isPurchaseActive && activePurchaseSubTab === 'payments'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <CreditCard className="w-3 h-3 shrink-0" />
                    <span className="truncate">Payments</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePurchaseSubTabSelect('returns')}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      isPurchaseActive && activePurchaseSubTab === 'returns'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span className="truncate">Debit Notes</span>
                  </button>
                </div>
              )}
            </div>

            {/* 3. Expandable Products Accordion (All Products + Categories) */}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => {
                  if (!isProductsActive) {
                    setActiveTab('products');
                    setIsProductsExpanded(true);
                    setIsMobileDrawerOpen(false);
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
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('products');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      activeTab === 'products'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Package className="w-3 h-3 shrink-0" />
                    <span className="truncate">All Products</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('categories');
                      setIsMobileDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left ${
                      activeTab === 'categories'
                        ? 'bg-[#4338CA] text-white shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span className="truncate">Categories</span>
                  </button>
                </div>
              )}
            </div>

            {/* 4. Suppliers */}
            <button
              type="button"
              onClick={() => handlePurchaseSubTabSelect('vendors')}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
                isPurchaseActive && activePurchaseSubTab === 'vendors'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">Suppliers</span>
            </button>
          </div>

          {/* Bottom Section: Settings/Profile & Status Pill */}
          <div className="p-2 border-t border-slate-200 space-y-2 bg-white">
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setIsMobileDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-bold transition-all text-left ${
                activeTab === 'settings'
                  ? 'bg-[#4338CA] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="truncate">Settings / Profile</span>
            </button>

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

        {/* ================= 3. MAIN ACTIVE VIEW ================= */}
        <main
          className={`flex-1 w-full min-w-0 max-w-full overflow-x-hidden ${
            activeTab === 'pos' || activeTab === 'categories'
              ? 'p-2.5 sm:p-3 lg:p-4 md:h-full md:min-h-0 md:overflow-hidden flex flex-col'
              : 'p-3 sm:p-6 lg:p-8 overflow-y-auto'
          }`}
        >
          {activeTab === 'pos' && (
            <PosBilling
              currentUser={currentUser}
              userProfile={activeProfile}
              onNavigateToProducts={navigateToProducts}
              onNavigateToSettings={navigateToSettings}
              isSidebarCollapsed={!isSidebarOpen}
            />
          )}

          {activeTab === 'products' && (
            <ProductMaster
              currentUser={currentUser}
              onNavigateToPos={navigateToPos}
            />
          )}

          {activeTab === 'categories' && (
            <ProductCategories
              currentUser={currentUser}
              onNavigateToProducts={navigateToProducts}
              onNavigateToPos={navigateToPos}
            />
          )}

          {isPurchaseActive && (
            <PurchaseBills
              currentUser={currentUser}
              userProfile={activeProfile}
              onNavigateToProducts={navigateToProducts}
              activeSubTab={activePurchaseSubTab}
              onSelectSubTab={(tab) => {
                if (tab === 'new' || tab === 'new-purchase') setActivePurchaseSubTab('new');
                else if (tab === 'ledger') setActivePurchaseSubTab('ledger');
                else if (tab === 'vendors') setActivePurchaseSubTab('vendors');
                else if (tab === 'payments') setActivePurchaseSubTab('payments');
                else if (tab === 'returns' || tab === 'debit-note') setActivePurchaseSubTab('returns');
              }}
            />
          )}

          {activeTab === 'sales' && (
            <SalesHistory
              currentUser={currentUser}
              userProfile={activeProfile}
              onNavigateToPos={navigateToPos}
            />
          )}

          {activeTab === 'credit-notes' && (
            <CreditNotes
              currentUser={currentUser}
              userProfile={activeProfile}
            />
          )}

          {activeTab === 'delivery-challans' && (
            <DeliveryChallans
              currentUser={currentUser}
              userProfile={activeProfile}
            />
          )}

          {activeTab === 'settings' && (
            <StoreSettings
              currentUser={currentUser}
              userProfile={activeProfile}
              onProfileUpdated={(updated) => setEditedProfile(updated)}
            />
          )}
        </main>
      </div>

      {/* ================= FOOTER ================= */}
      <footer
        className={`w-full max-w-full border-t border-slate-200 bg-white py-3 px-3 text-center text-[11px] text-slate-500 shrink-0 ${
          activeTab === 'pos' || activeTab === 'categories' ? 'md:hidden' : ''
        }`}
      >
        Nivo POS • Module 3 (Counter POS Billing, Product Master & Sales History) • Multi-Tenant Active
      </footer>
    </div>
  );
};
