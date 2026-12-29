import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Home from './features/home/Home.jsx';
import Learn from './features/learn/Learn.jsx';
import Gallery from './features/gallery/Gallery.jsx';
import Studio from './features/studio/Studio.jsx';
import Profile from './features/profile/Profile.jsx';
import Licences from './features/library/Licences.jsx';
import { requestUpgrade } from './shared/entitlements.ts';

const h = React.createElement;
const SIDE_STORAGE_KEY = 'love-typography-side';

const ROUTES = {
  home: { label: 'Home', title: 'Love Typography — Typography, learned by doing' },
  learn: { label: 'Learn', title: 'Learn — Love Typography' },
  gallery: { label: 'Research', title: 'Research — Love Typography' },
  studio: { label: 'Practise', title: 'Practise — Love Typography' },
  profile: { label: 'Profile', title: 'Profile — Love Typography' },
  fonts: { label: 'Fonts & licences', title: 'Fonts & licences — Love Typography' },
};

const ROUTE_ALIASES = {
  practise: 'studio',
  practice: 'studio',
  research: 'gallery',
  licences: 'fonts',
  licenses: 'fonts',
};

const NAV_ITEMS = [
  { key: 'learn', href: '#learn', label: 'Learn' },
  { key: 'studio', href: '#studio', label: 'Practise' },
  { key: 'gallery', href: '#gallery', label: 'Research' },
];

function loadSavedSide() {
  try {
    return window.localStorage.getItem(SIDE_STORAGE_KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

function saveSide(side) {
  try {
    window.localStorage.setItem(SIDE_STORAGE_KEY, side === 'ar' ? 'ar' : 'en');
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

function parseHash(rawHash) {
  const cleaned = (rawHash || '').replace(/^#\/?/, '').trim();
  if (!cleaned) {
    return { route: 'home', param: undefined };
  }
  const slashIndex = cleaned.indexOf('/');
  const rawHead = (slashIndex === -1 ? cleaned : cleaned.slice(0, slashIndex)).toLowerCase();
  const head = ROUTE_ALIASES[rawHead] || rawHead;
  const tail = slashIndex === -1 ? undefined : decodeURIComponent(cleaned.slice(slashIndex + 1));

  if (head in ROUTES) {
    return { route: head, param: tail || undefined };
  }
  return { route: 'home', param: undefined };
}

function renderRoute({ route, param }, side, onSideChange) {
  switch (route) {
    case 'learn':
      return h(Learn, { key: `learn:${param || ''}`, id: param });
    case 'gallery':
      return h(Gallery, { key: 'gallery' });
    case 'studio':
      return h(Studio, {
        key: `studio:${param || ''}`,
        boardId: param,
        side,
        onSideChange,
      });
    case 'profile':
      return h(Profile, { key: 'profile' });
    case 'fonts':
      return h(Licences, { key: 'fonts' });
    case 'home':
    default:
      return h(Home, { key: 'home' });
  }
}

function App() {
  const [locationState, setLocationState] = useState(() => parseHash(window.location.hash));
  const [side, setSide] = useState(loadSavedSide);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const contentRef = useRef(null);
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const badgeRef = useRef(null);
  const isFirstRender = useRef(true);

  const handleSideChange = (nextSide) => {
    const normalized = nextSide === 'ar' ? 'ar' : 'en';
    setSide(normalized);
    saveSide(normalized);
  };

  useEffect(() => {
    const onHashChange = () => {
      setLocationState(parseHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const meta = ROUTES[locationState.route] || ROUTES.home;
    document.title = meta.title;

    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const mainEl = contentRef.current;
    if (mainEl) {
      mainEl.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }, [locationState.route, locationState.param]);

  useEffect(() => {
    const onUpgradeRequest = () => {
      if (document.activeElement instanceof HTMLElement) {
        returnFocusRef.current = document.activeElement;
      } else {
        returnFocusRef.current = badgeRef.current;
      }
      setUpgradeOpen(true);
    };
    window.addEventListener('typolab:upgrade', onUpgradeRequest);
    return () => window.removeEventListener('typolab:upgrade', onUpgradeRequest);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (upgradeOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [upgradeOpen]);

  const closeUpgradeDialog = () => {
    setUpgradeOpen(false);
    const target = returnFocusRef.current || badgeRef.current;
    if (target && typeof target.focus === 'function') {
      requestAnimationFrame(() => target.focus());
    }
  };

  const handleDialogBackdropClick = (event) => {
    if (event.target === dialogRef.current) {
      closeUpgradeDialog();
    }
  };

  return h(
    React.Fragment,
    null,
    h(
      'a',
      {
        className: 'skip-link',
        href: '#content',
        onClick(event) {
          event.preventDefault();
          contentRef.current?.focus();
        },
      },
      'Skip to content'
    ),
    h(
      'header',
      { className: 'site-header' },
      h(
        'div',
        { className: 'wrap site-header-inner' },
        h(
          'a',
          { className: 'brand-mark', href: '#home', 'aria-label': 'Love Typography home' },
          'Love Typography',
          h('span', null, '.')
        ),
        h(
          'nav',
          { id: 'nav', 'aria-label': 'Primary' },
          NAV_ITEMS.map((item) =>
            h(
              'a',
              {
                key: item.key,
                href: item.href,
                'aria-current': locationState.route === item.key ? 'page' : undefined,
              },
              item.label
            )
          )
        ),
        h(
          'div',
          { className: 'header-actions' },
          h(
            'div',
            { className: 'side-switch', role: 'group', 'aria-label': 'Script side' },
            h(
              'button',
              {
                type: 'button',
                className: 'side-switch-btn',
                'aria-pressed': side === 'en',
                onClick: () => handleSideChange('en'),
              },
              'English'
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'side-switch-btn',
                lang: 'ar',
                dir: 'rtl',
                'aria-pressed': side === 'ar',
                onClick: () => handleSideChange('ar'),
              },
              'العربية'
            )
          ),
          h(
            'a',
            {
              className: 'header-profile-link',
              href: '#profile',
              'aria-current': locationState.route === 'profile' ? 'page' : undefined,
            },
            'Profile'
          ),
          h(
            'button',
            {
              ref: badgeRef,
              type: 'button',
              className: 'launch-badge',
              onClick: () => requestUpgrade(),
            },
            h('span', { className: 'launch-badge-dot', 'aria-hidden': 'true' }),
            h('span', null, 'Free launch version')
          )
        )
      )
    ),
    h(
      'main',
      { id: 'content', className: 'wrap', ref: contentRef, tabIndex: -1 },
      renderRoute(locationState, side, handleSideChange)
    ),
    h(
      'footer',
      { className: 'site-footer' },
      h(
        'div',
        { className: 'wrap' },
        h(
          'div',
          { className: 'footer-top' },
          h('p', { className: 'kicker' }, 'Typeface Credits & Open Licenses'),
          h(
            'p',
            { className: 'footer-note' },
            'Love Typography v1 is free and open for learning, research, and studio practice. Open-source Google and Adobe faces load under their respective licences; any local font you add stays private in this browser.'
          ),
          h(
            'div',
            { className: 'footer-links' },
            h(
              'a',
              { className: 'footer-fonts-link', href: '#fonts' },
              'Fonts & licences ',
              h('span', { 'aria-hidden': 'true' }, '→')
            ),
            h(
              'nav',
              { className: 'footer-nav', 'aria-label': 'Footer' },
              h('a', { href: '#learn' }, 'Learn'),
              h('a', { href: '#studio' }, 'Practise'),
              h('a', { href: '#gallery' }, 'Research'),
              h('a', { href: '#profile' }, 'Profile')
            )
          )
        )
      )
    ),
    h(
      'dialog',
      {
        id: 'upgrade',
        ref: dialogRef,
        'aria-labelledby': 'upgrade-title',
        onCancel: (event) => {
          event.preventDefault();
          closeUpgradeDialog();
        },
        onClick: handleDialogBackdropClick,
      },
      h(
        'div',
        { className: 'upgrade-box' },
        h(
          'div',
          { className: 'upgrade-head' },
          h(
            'div',
            null,
            h('p', { className: 'kicker' }, 'Launch edition · v1'),
            h('h2', { id: 'upgrade-title' }, 'Everything is free right now')
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'upgrade-close',
              onClick: closeUpgradeDialog,
              'aria-label': 'Close dialog',
            },
            'Close'
          )
        ),
        h(
          'div',
          { className: 'upgrade-body' },
          h(
            'p',
            null,
            'Every lesson, research specimen, local font upload, and SVG/PNG export is unlocked during this public v1 launch. Your progress and boards stay in your browser.'
          ),
          h('p', null, 'Potential future subscription additions may include:'),
          h(
            'ul',
            { className: 'upgrade-list' },
            h('li', null, 'Cross-device cloud sync for lesson progress and saved boards'),
            h('li', null, 'Shared team specimen libraries and critique workspaces'),
            h('li', null, 'Extended foundry specimen packs and print-ready templates')
          ),
          h(
            'div',
            { className: 'upgrade-foot' },
            h(
              'button',
              { type: 'button', className: 'btn', onClick: closeUpgradeDialog },
              'Continue free'
            )
          )
        )
      )
    )
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(h(App));
}

if (import.meta.env?.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline shell worker registration is best-effort.
    });
  });
}
