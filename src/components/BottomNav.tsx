import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import { useUiDesign } from '../utils/uiDesignPresets';

export type TabId = 'home' | 'transactions' | 'ledger' | 'profile';

interface BottomNavProps {
  activeTab: TabId;
  lang: Language;
  onTabChange: (tab: TabId) => void;
  onQuickEntry?: (type: 'income' | 'expense') => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  lang,
  onTabChange,
  onQuickEntry
}) => {
  const { meta } = useUiDesign();
  const isBn = lang === 'bn';
  const navStyle = meta.navStyle;

  const navBarRef = useRef<HTMLElement | null>(null);
  const shapeRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const itemRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    home: null,
    transactions: null,
    ledger: null,
    profile: null
  });
  const longPressMenuRef = useRef<HTMLDivElement | null>(null);

  const pressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const lastScrollYRef = useRef(typeof window !== 'undefined' ? window.scrollY : 0);
  const scrollTimerRef = useRef<number | null>(null);

  const [isNavHidden, setIsNavHidden] = useState(false);
  const [showLongPressMenu, setShowLongPressMenu] = useState(false);

  const updateCurve = useCallback(() => {
    if (navStyle !== 'curved') return;
    const nav = navBarRef.current;
    const shape = shapeRef.current;
    const path = pathRef.current;
    const activeEl = itemRefs.current[activeTab];
    if (!nav || !shape || !path || !activeEl) return;

    const width = nav.clientWidth;
    const height = nav.clientHeight;
    if (!width || !height) return;

    const anchorEl =
      activeEl.offsetParent === nav
        ? activeEl
        : activeEl.parentElement && activeEl.parentElement.offsetParent === nav
          ? activeEl.parentElement
          : activeEl;
    const center = anchorEl.offsetLeft + anchorEl.offsetWidth / 2;

    const curveWidth = Math.min(92, width * 0.23);
    const depth = Math.min(48, height * 0.72);

    const x1 = center - curveWidth;
    const x2 = center + curveWidth;

    const d = `
      M 0 0
      L ${x1} 0
      C ${center - curveWidth * 0.55} 0,
        ${center - curveWidth * 0.55} ${depth},
        ${center} ${depth}
      C ${center + curveWidth * 0.55} ${depth},
        ${center + curveWidth * 0.55} 0,
        ${x2} 0
      L ${width} 0
      L ${width} ${height}
      L 0 ${height}
      Z
    `;

    shape.setAttribute('viewBox', `0 0 ${width} ${height}`);
    path.setAttribute('d', d);
  }, [activeTab, navStyle]);

  useLayoutEffect(() => {
    updateCurve();
  }, [updateCurve, lang]);

  useEffect(() => {
    const handleResize = () => updateCurve();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.addEventListener('load', handleResize);
    const rafId = window.requestAnimationFrame(handleResize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && navBarRef.current) {
      resizeObserver = new ResizeObserver(() => {
        updateCurve();
      });
      resizeObserver.observe(navBarRef.current);
      Object.values(itemRefs.current).forEach((el) => {
        if (el) resizeObserver?.observe(el);
      });
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.removeEventListener('load', handleResize);
      window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, [updateCurve]);

  useEffect(() => {
    setIsNavHidden(false);
  }, [activeTab]);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      if (currentScrollY > lastScrollYRef.current && currentScrollY > 50) {
        setIsNavHidden(true);
        setShowLongPressMenu(false);
      } else {
        setIsNavHidden(false);
      }
      lastScrollYRef.current = currentScrollY;

      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = window.setTimeout(() => {
        setIsNavHidden(false);
      }, 900);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  const closePopupMenu = useCallback(() => {
    setShowLongPressMenu(false);
    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 100);
  }, []);

  useEffect(() => {
    if (!showLongPressMenu) return;
    const handleDocumentClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      const trxBtn = itemRefs.current.transactions;
      const menuEl = longPressMenuRef.current;
      if (!target) return;
      if (menuEl?.contains(target) || trxBtn?.contains(target)) return;
      closePopupMenu();
    };

    document.addEventListener('mousedown', handleDocumentClick);
    document.addEventListener('touchstart', handleDocumentClick, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleDocumentClick);
      document.removeEventListener('touchstart', handleDocumentClick);
    };
  }, [showLongPressMenu, closePopupMenu]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
    };
  }, []);

  const triggerTabClick = (tab: TabId) => {
    if (tab === 'transactions' && suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    sounds.playTap();
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(30);
      }
    } catch {}

    closePopupMenu();
    onTabChange(tab);
  };

  const startLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
    }
    suppressNextClickRef.current = false;
    pressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      setShowLongPressMenu(true);
      sounds.playTap();
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([50, 50, 50]);
        }
      } catch {}
    }, 400);
  };

  const cancelLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const handleLongPressOption = (type: 'income' | 'expense', e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    sounds.playTap();
    closePopupMenu();
    if (onQuickEntry) {
      onQuickEntry(type);
    }
  };

  const navModeClass =
    navStyle === 'floating_pill'
      ? 'ui-nav-floating'
      : navStyle === 'glass_pill'
        ? 'ui-nav-floating ui-nav-glass'
        : navStyle === 'docked_clean'
          ? 'ui-nav-docked'
          : navStyle === 'minimal_bar'
            ? 'ui-nav-minimal'
            : '';

  return (
    <nav
      ref={navBarRef}
      id="bottomNav"
      aria-label={isBn ? 'মূল নেভিগেশন' : 'Main Navigation'}
      className={`pcn-bottom-nav print:hidden ${navModeClass} ${isNavHidden ? 'hide-nav' : ''}`}
    >
      {/* Dynamic SVG Curved Background (classic_protyasha only) */}
      {navStyle === 'curved' && (
        <svg
          ref={shapeRef}
          id="navShape"
          className="pcn-nav-shape"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path ref={pathRef} id="navPath" />
        </svg>
      )}

      {/* 1. Home (হোম) */}
      <button
        ref={(el) => {
          itemRefs.current.home = el;
        }}
        type="button"
        aria-current={activeTab === 'home' ? 'page' : undefined}
        onClick={() => triggerTabClick('home')}
        className={`pcn-nav-item ${activeTab === 'home' ? 'active' : ''}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20h14V9.5" />
          <path d="M9 20v-6h6v6" />
        </svg>
        <span className="pcn-nav-text">{isBn ? 'হোম' : 'Home'}</span>
      </button>

      {/* 2. Transactions (লেনদেন) with Long Press Income / Expense Quick Entry */}
      <div className="pcn-nav-item-wrap">
        <button
          ref={(el) => {
            itemRefs.current.transactions = el;
          }}
          id="transactionBtn"
          type="button"
          aria-current={activeTab === 'transactions' ? 'page' : undefined}
          onMouseDown={startLongPress}
          onTouchStart={startLongPress}
          onMouseUp={cancelLongPress}
          onMouseLeave={cancelLongPress}
          onTouchEnd={cancelLongPress}
          onTouchCancel={cancelLongPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => triggerTabClick('transactions')}
          className={`pcn-nav-item ${activeTab === 'transactions' ? 'active' : ''}`}
        >
          <svg className="pcn-taka-icon" viewBox="0 0 24 24" aria-hidden="true">
            <text
              x="12"
              y="18.5"
              textAnchor="middle"
              fontSize="20"
              fontWeight="bold"
              fontFamily="Arial, sans-serif"
              fill="currentColor"
              stroke="none"
            >
              ৳
            </text>
          </svg>
          <span className="pcn-nav-text">{isBn ? 'লেনদেন' : 'History'}</span>
        </button>

        <div
          ref={longPressMenuRef}
          id="longPressMenu"
          role="menu"
          aria-label={isBn ? 'দ্রুত আয়-ব্যয় এন্ট্রি' : 'Quick Income/Expense Entry'}
          className={`pcn-long-press-menu ${showLongPressMenu ? 'show' : ''}`}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={(e) => handleLongPressOption('income', e)}
            className="pcn-lp-btn income"
          >
            {isBn ? '+ আয়' : '+ Income'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={(e) => handleLongPressOption('expense', e)}
            className="pcn-lp-btn expense"
          >
            {isBn ? '- ব্যয়' : '- Expense'}
          </button>
        </div>
      </div>

      {/* 3. Account Book (হিসাব খাতা) */}
      <button
        ref={(el) => {
          itemRefs.current.ledger = el;
        }}
        type="button"
        aria-current={activeTab === 'ledger' ? 'page' : undefined}
        onClick={() => triggerTabClick('ledger')}
        className={`pcn-nav-item ${activeTab === 'ledger' ? 'active' : ''}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 5.5c3-1.5 6-.8 9 1.2v14c-3-2-6-2.7-9-1.2z" />
          <path d="M21 5.5c-3-1.5-6-.8-9 1.2v14c3-2 6-2.7 9-1.2z" />
          <path d="M12 7v14" />
          <path d="M6 9l3 1" />
          <path d="M18 9l-3 1" />
        </svg>
        <span className="pcn-nav-text">{isBn ? 'হিসাব খাতা' : 'Ledger'}</span>
      </button>

      {/* 4. Menu (মেনু) */}
      <button
        ref={(el) => {
          itemRefs.current.profile = el;
        }}
        type="button"
        aria-current={activeTab === 'profile' ? 'page' : undefined}
        onClick={() => triggerTabClick('profile')}
        className={`pcn-nav-item ${activeTab === 'profile' ? 'active' : ''}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M3 12h18" />
          <path d="M3 18h18" />
        </svg>
        <span className="pcn-nav-text">{isBn ? 'মেনু' : 'Menu'}</span>
      </button>
    </nav>
  );
};
