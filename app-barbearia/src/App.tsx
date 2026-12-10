import React, { useEffect, useState } from 'react';
import { OfflineIndicator } from './client/components/OfflineIndicator.tsx';
import { AdminPortal } from './client/pages/AdminPortal.tsx';
import { CancelBookingView } from './client/pages/CancelBookingView.tsx';
import { PublicStorefront } from './client/pages/PublicStorefront.tsx';

type AppView =
  | { kind: 'public' }
  | { kind: 'admin' }
  | { kind: 'cancel'; token: string };

function resolveViewFromLocation(): AppView {
  const params = new URLSearchParams(window.location.search);
  const cancelToken = params.get('cancelToken') || params.get('token');
  if (cancelToken) {
    return { kind: 'cancel', token: cancelToken };
  }
  if (window.location.pathname.startsWith('/admin')) {
    return { kind: 'admin' };
  }
  return { kind: 'public' };
}

export default function App() {
  const [view, setView] = useState<AppView>(() => resolveViewFromLocation());

  useEffect(() => {
    const onPopState = () => setView(resolveViewFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (next: AppView) => {
    setView(next);
    if (next.kind === 'admin') {
      window.history.pushState({}, '', '/admin');
    } else if (next.kind === 'public') {
      window.history.pushState({}, '', '/');
    }
  };

  return (
    <>
      {view.kind === 'cancel' ? (
        <CancelBookingView
          token={view.token}
          onBackHome={() => navigateTo({ kind: 'public' })}
        />
      ) : view.kind === 'admin' ? (
        <AdminPortal onBackPublic={() => navigateTo({ kind: 'public' })} />
      ) : (
        <PublicStorefront />
      )}
      <OfflineIndicator />
    </>
  );
}
