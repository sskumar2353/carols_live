import React, { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { JoinCarolsModal } from './components/carols/JoinCarolsModal';
import { PickupRequestModal } from './components/community/PickupRequestModal';
import { CreatePostModal } from './components/community/CreatePostModal';
import { AuthPanels } from './components/auth/AuthPanels';
import { Modal } from './components/ui/Primitives';
import { HomePage } from './pages/HomePage';
import {
  AnnouncementsPage,
  CommunityPage,
  CompletedHousesPage,
  CurrentLocationPage,
  MapPage,
  PickupsPage,
  ProfilePage,
  SchedulePage,
  UpcomingHousesPage
} from './pages/PublicPages';
import { CoordinatorDashboardPage } from './pages/CoordinatorDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import {
  apiFetch,
  cacheSnapshot,
  clearStoredAuth,
  connectRealtime,
  getCachedSnapshot,
  getStoredRefreshToken,
  getStoredToken
} from './lib/api';

export default function App() {
  const [snapshot, setSnapshot] = useState(() => getCachedSnapshot());
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('home');
  const [connectionState, setConnectionState] = useState('connecting');
  const [focusPoint, setFocusPoint] = useState(null);

  // Modals
  const [joinOpen, setJoinOpen] = useState(false);
  const [pickupOpen, setPickupOpen] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState(null); // null | 'login' | 'register'

  useEffect(() => {
    let active = true;

    async function boot() {
      try {
        const stateRes = await apiFetch('/api/carols/state');
        if (active) {
          setSnapshot(stateRes);
          cacheSnapshot(stateRes);
        }
      } catch {
        // Fallback to cached snapshot if available while offline
      }

      if (getStoredToken()) {
        try {
          const meRes = await apiFetch('/api/auth/me');
          if (active) setUser(meRes.user);
        } catch {
          clearStoredAuth();
          if (active) setUser(null);
        }
      }
    }

    boot();

    const disconnect = connectRealtime(
      (nextSnapshot) => {
        if (active) setSnapshot(nextSnapshot);
      },
      (status) => {
        if (active) setConnectionState(status);
      }
    );

    return () => {
      active = false;
      disconnect();
    };
  }, []);

  function handleNavigate(tab) {
    if (tab !== 'map') setFocusPoint(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleViewLocation(point) {
    setFocusPoint(point);
    setActiveTab('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleJoinCarols() {
    setJoinOpen(true);
    try {
      const res = await apiFetch('/api/carols/join', { method: 'POST' });
      if (res.snapshot) setSnapshot(res.snapshot);
    } catch {
      // Non-blocking
    }
  }

  async function handleAuthenticated(nextUser) {
    setUser(nextUser);
    setAuthModalMode(null);
    try {
      const fresh = await apiFetch('/api/carols/state');
      setSnapshot(fresh);
    } catch {
      // Non-blocking
    }
  }

  async function handleLogout() {
    const refreshToken = getStoredRefreshToken();
    try {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken })
      });
    } catch {
      // Clear client session even if network is offline
    }
    clearStoredAuth();
    setUser(null);
    if (activeTab === 'coordinator' || activeTab === 'admin') {
      setActiveTab('home');
    }
    try {
      const fresh = await apiFetch('/api/carols/state');
      setSnapshot(fresh);
      cacheSnapshot(fresh);
    } catch {
      // Non-blocking
    }
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 rounded-2xl bg-[#0F3D2E] mx-auto animate-pulse" />
          <p className="font-display text-lg font-bold text-[#18211D]">
            Loading Christmas Carols Live...
          </p>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      activeTab={activeTab}
      onNavigate={handleNavigate}
      snapshot={snapshot}
      user={user}
      connectionState={connectionState}
      onNeedPickup={() => setPickupOpen(true)}
      onViewLocation={handleViewLocation}
      onLogout={handleLogout}
    >
      {activeTab === 'home' && (
        <HomePage
          snapshot={snapshot}
          user={user}
          connectionState={connectionState}
          onNavigate={handleNavigate}
          onJoinCarols={handleJoinCarols}
          onNeedPickup={() => setPickupOpen(true)}
          onOpenPostModal={() => setPostOpen(true)}
          onViewLocation={handleViewLocation}
          onSnapshotUpdate={setSnapshot}
        />
      )}

      {activeTab === 'current' && (
        <CurrentLocationPage
          snapshot={snapshot}
          connectionState={connectionState}
          onJoinCarols={handleJoinCarols}
          onNavigate={handleNavigate}
          onNeedPickup={() => setPickupOpen(true)}
        />
      )}

      {activeTab === 'map' && (
        <MapPage
          snapshot={snapshot}
          focusPoint={focusPoint}
          onClearFocus={() => setFocusPoint(null)}
        />
      )}

      {activeTab === 'schedule' && (
        <SchedulePage snapshot={snapshot} onViewLocation={handleViewLocation} />
      )}

      {activeTab === 'completed' && (
        <CompletedHousesPage snapshot={snapshot} onViewLocation={handleViewLocation} />
      )}

      {activeTab === 'upcoming' && (
        <UpcomingHousesPage snapshot={snapshot} onViewLocation={handleViewLocation} />
      )}

      {activeTab === 'community' && (
        <CommunityPage
          snapshot={snapshot}
          user={user}
          onOpenPostModal={() => setPostOpen(true)}
          onNeedPickup={() => setPickupOpen(true)}
          onViewLocation={handleViewLocation}
          onSnapshotUpdate={setSnapshot}
        />
      )}

      {activeTab === 'pickups' && (
        <PickupsPage
          snapshot={snapshot}
          user={user}
          onNeedPickup={() => setPickupOpen(true)}
          onViewLocation={handleViewLocation}
          onSnapshotUpdate={setSnapshot}
        />
      )}

      {activeTab === 'announcements' && (
        <AnnouncementsPage snapshot={snapshot} user={user} onSnapshotUpdate={setSnapshot} />
      )}

      {activeTab === 'profile' && (
        <ProfilePage
          user={user}
          onAuthenticated={handleAuthenticated}
          onLogout={handleLogout}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'coordinator' && (
        <CoordinatorDashboardPage
          snapshot={snapshot}
          user={user}
          onSnapshotUpdate={setSnapshot}
          onViewLocation={handleViewLocation}
          onNavigate={handleNavigate}
          onLogout={handleLogout}
        />
      )}

      {activeTab === 'admin' && (
        <AdminDashboardPage
          snapshot={snapshot}
          user={user}
          onSnapshotUpdate={setSnapshot}
          onViewLocation={handleViewLocation}
          onNavigate={handleNavigate}
          onLogout={handleLogout}
        />
      )}

      {/* Reusable Action Modals */}
      <JoinCarolsModal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        snapshot={snapshot}
        onViewOnMap={() => handleNavigate('map')}
      />

      <PickupRequestModal
        open={pickupOpen}
        onClose={() => setPickupOpen(false)}
        user={user}
        onOpenAuth={(mode) => setAuthModalMode(mode)}
        onSuccess={setSnapshot}
      />

      <CreatePostModal
        open={postOpen}
        onClose={() => setPostOpen(false)}
        user={user}
        onOpenAuth={(mode) => setAuthModalMode(mode)}
        onSuccess={setSnapshot}
      />

      <Modal
        open={Boolean(authModalMode)}
        onClose={() => setAuthModalMode(null)}
        title="Sign In or Register"
        subtitle="Quick mobile sign-in to participate in posts & pickups"
      >
        <AuthPanels
          initialMode={authModalMode || 'register'}
          onAuthenticated={handleAuthenticated}
        />
      </Modal>
    </AppShell>
  );
}
