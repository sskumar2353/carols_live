import React from 'react';
import {
  Bell,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Home,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Shield,
  User
} from 'lucide-react';
import { FairyLightsGarland, SnowfallCanvas } from '../christmas/ChristmasTheme';
import { formatClock } from '../../lib/maps';

export function AppShell({
  activeTab,
  onNavigate,
  snapshot,
  user,
  connectionState = 'connecting',
  onNeedPickup,
  onViewLocation,
  onLogout,
  children
}) {
  const isCoordinator = user && (user.role === 'coordinator' || user.role === 'admin');
  const isAdmin = user && user.role === 'admin';

  const sidebarItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'current', label: 'Current Location', icon: MapPin },
    { id: 'map', label: 'Live Map', icon: MapIcon },
    { id: 'schedule', label: 'Schedule', icon: Calendar },
    { id: 'completed', label: 'Completed Houses', icon: CheckCircle2 },
    { id: 'upcoming', label: 'Upcoming Houses', icon: Clock },
    { id: 'community', label: 'Community Feed', icon: MessageSquare },
    { id: 'pickups', label: 'Pickup Requests', icon: Car },
    { id: 'announcements', label: 'Announcements', icon: Bell },
    { id: 'profile', label: 'Profile', icon: User }
  ];

  const mobileTabs = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'current', label: 'Current', icon: MapPin },
    { id: 'schedule', label: 'Schedule', icon: Calendar },
    { id: 'community', label: 'Community', icon: MessageSquare },
    { id: 'profile', label: 'Profile', icon: User }
  ];

  const nextSchedule = snapshot?.todaySchedules?.find((s) => s.status === 'Scheduled') || null;
  const pinnedAnnouncements = (snapshot?.announcements || []).slice(0, 2);
  const pendingPickups = (snapshot?.pickupRequests || [])
    .filter((p) => ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'pending'].includes(p.status))
    .slice(0, 2);
  const recentLogs = (snapshot?.activityLogs || []).slice(0, 5);
  const lastUpdatedLabel = snapshot?.currentLocation?.updated_at
    ? formatClock(snapshot.currentLocation.updated_at, snapshot?.timezone)
    : '';
  const connBadgeMap = {
    connected: {
      cls: 'bg-[#175737] text-[#B8F7D4] border-[#349363]',
      dot: 'bg-[#4ADE80] animate-pulse',
      label: 'Connected'
    },
    connecting: {
      cls: 'bg-[#3C2D12] text-[#F6D57A] border-[#D4A438]/40',
      dot: 'bg-[#F6D57A] animate-pulse',
      label: 'Connecting...'
    },
    reconnecting: {
      cls: 'bg-[#3C2D12] text-[#F6D57A] border-[#D4A438]/40',
      dot: 'bg-amber-400 animate-pulse',
      label: 'Reconnecting...'
    },
    offline: {
      cls: 'bg-[#5A1A1A] text-[#FFD4D4] border-[#F87171]/50',
      dot: 'bg-[#F87171]',
      label: 'Offline'
    }
  };
  const connUi = connBadgeMap[connectionState] || connBadgeMap.connecting;

  return (
    <div className="min-h-screen flex flex-col relative">
      <SnowfallCanvas />

      {/* Festive Deep Pine Sticky Header + Twinkling Fairy Lights */}
      <header className="sticky top-0 z-30">
        <div className="bg-[#103D27]/95 backdrop-blur-md text-white border-b border-[#D4A438]/35 shadow-sm">
          <div className="max-w-[1400px] mx-auto px-4 h-16 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="flex items-center gap-3 text-left cursor-pointer xmas-btn-pop"
            >
              <div className="w-11 h-11 rounded-2xl bg-[#0A291A] border border-[#D4A438]/55 grid place-items-center shadow-sm overflow-hidden p-1">
                <img
                  src="/tpc-logo.png"
                  alt="The Potter's Church logo"
                  className="w-full h-full object-contain mix-blend-screen"
                />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#F6D57A]">
                  {snapshot?.settings?.churchName || "The Potter's Church"}
                </p>
                <h1 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
                  {snapshot?.settings?.carolGroupName || snapshot?.settings?.groupName || 'Christmas Carols Live'}
                </h1>
              </div>
            </button>

            <div className="flex items-center gap-2">
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${connUi.cls}`}
                title={lastUpdatedLabel ? `Last updated ${lastUpdatedLabel}` : 'Realtime sync status'}
              >
                <span className={`w-2 h-2 rounded-full ${connUi.dot}`} />
                {connUi.label}
              </span>

              <button
                type="button"
                onClick={onNeedPickup}
                className="xmas-btn-pop inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#C4242B] hover:bg-[#A61B22] border border-[#F6D57A]/40 text-white text-xs font-bold shadow cursor-pointer"
              >
                <Car className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Need Pickup?</span>
                <span className="xs:hidden">Pickup</span>
              </button>

              {isCoordinator && (
                <button
                  type="button"
                  onClick={() => onNavigate('coordinator')}
                  className={`xmas-btn-pop hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border ${
                    activeTab === 'coordinator'
                      ? 'bg-[#D4A438] text-[#1A1102] border-[#F6D57A]'
                      : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  Coordinator
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className={`xmas-btn-pop hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border ${
                    activeTab === 'admin'
                      ? 'bg-[#F6D57A] text-[#1A1102] border-white'
                      : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  Admin
                </button>
              )}

              {user && (
                <button
                  type="button"
                  onClick={onLogout}
                  title={`Sign out (${user.name})`}
                  className="xmas-btn-pop inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-[#B91C1C] border border-white/25 text-white text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              )}
            </div>
          </div>
        </div>
        <FairyLightsGarland />
      </header>

      {/* Main 3-Zone Desktop / 1-Col Mobile Container */}
      <div className="relative z-10 flex-1 max-w-[1400px] w-full mx-auto px-4 pt-2 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)_330px] gap-6 items-start">
        {/* Left Sidebar (Desktop) */}
        <aside className="hidden lg:block sticky top-24 space-y-4">
          <nav className="card-warm p-3 space-y-1" aria-label="Primary navigation">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-active={isActive ? 'true' : 'false'}
                  onClick={() => onNavigate(item.id)}
                  className={`xmas-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-[#11442B] to-[#1A5C3B] text-white'
                      : 'text-[#4C5B53] hover:bg-[#FBF7F0] hover:text-[#17211C]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F6D57A]' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {(isCoordinator || isAdmin) && <div className="my-2 border-t border-[#E6DCCB]" />}

            {isCoordinator && (
              <button
                type="button"
                data-active={activeTab === 'coordinator' ? 'true' : 'false'}
                onClick={() => onNavigate('coordinator')}
                className={`xmas-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
                  activeTab === 'coordinator'
                    ? 'bg-[#C8962E] text-[#1A1102]'
                    : 'text-[#11442B] bg-[#E3F0E9]/70 hover:bg-[#E3F0E9]'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" />
                <span>Coordinator Deck</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                data-active={activeTab === 'admin' ? 'true' : 'false'}
                onClick={() => onNavigate('admin')}
                className={`xmas-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-[#B91C1C] text-white'
                    : 'text-[#B91C1C] bg-[#FCE8E8]/75 hover:bg-[#FCE8E8]'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>Admin Console</span>
              </button>
            )}
          </nav>

          {/* Compact Role Card */}
          <div className="card-warm p-4 border-[#D4A438]/35">
            {user ? (
              <div className="space-y-2.5">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8962E]">
                    Signed in as {user.role}
                  </p>
                  <p className="font-bold text-sm text-[#17211C] mt-0.5">{user.name}</p>
                  <p className="text-xs text-[#4C5B53] font-mono-tech">{user.mobile}</p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="xmas-btn-pop w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border border-[#F5C2C2] bg-[#FCE8E8]/70 hover:bg-[#FCE8E8] text-[#B91C1C] text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Logout
                </button>
              </div>
            ) : (
              <div>
                <p className="font-bold text-sm text-[#17211C]">Joining the Carols?</p>
                <p className="text-xs text-[#4C5B53] mt-0.5">
                  Register with just your name &amp; mobile to post or request pickup.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="xmas-btn-pop mt-2.5 w-full py-2 rounded-xl bg-[#11442B] hover:bg-[#1A5C3B] text-white text-xs font-bold cursor-pointer"
                >
                  Register / Sign In
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Center Main Content with Page Transition */}
        <main key={activeTab} className="min-w-0 space-y-5 xmas-page-enter">
          {children}
        </main>

        {/* Right Live Rail (Desktop) */}
        <aside className="hidden lg:block sticky top-24 space-y-4">
          {/* Next House Card */}
          <div className="card-warm p-4 bg-[#FCF3DB]/60 border-[#D4A438]/40">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A6F14]">
                🎄 Next House
              </span>
              {nextSchedule && (
                <span className="text-xs font-bold text-[#17211C]">{nextSchedule.planned_time}</span>
              )}
            </div>
            {nextSchedule ? (
              <div>
                <p className="font-display text-lg font-bold text-[#17211C]">
                  {nextSchedule.house?.name}
                </p>
                <p className="text-xs text-[#4C5B53] mt-0.5">{nextSchedule.house?.address}</p>
                <button
                  type="button"
                  onClick={() => onNavigate('upcoming')}
                  className="mt-2.5 text-xs font-bold text-[#11442B] hover:underline cursor-pointer"
                >
                  See all upcoming houses &rarr;
                </button>
              </div>
            ) : (
              <p className="text-xs text-[#4C5B53]">No more houses queued for today.</p>
            )}
          </div>

          {/* Announcements */}
          <div className="card-warm p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#11442B]">
                Announcements
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('announcements')}
                className="text-xs font-semibold text-[#4C5B53] hover:text-[#17211C] cursor-pointer"
              >
                View all
              </button>
            </div>
            {pinnedAnnouncements.map((ann) => (
              <div
                key={ann.id}
                className={`p-3 rounded-xl border text-xs ${
                  ann.is_pinned
                    ? 'bg-[#FCF3DB] border-[#E8CC85] text-[#17211C]'
                    : 'bg-[#FBF7F0] border-[#E6DCCB] text-[#4C5B53]'
                }`}
              >
                {ann.is_pinned && (
                  <span className="inline-block text-[10px] font-extrabold uppercase text-[#9A6F14] mb-1">
                    📢 Pinned
                  </span>
                )}
                <p className="leading-relaxed">{ann.message}</p>
              </div>
            ))}
          </div>

          {/* Active Pickup Requests */}
          <div className="card-warm p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#B91C1C]">
                Pickup Requests ({pendingPickups.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('pickups')}
                className="text-xs font-semibold text-[#4C5B53] hover:text-[#17211C] cursor-pointer"
              >
                All
              </button>
            </div>
            {pendingPickups.length === 0 ? (
              <p className="text-xs text-[#4C5B53]">No active pickup requests.</p>
            ) : (
              pendingPickups.map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-[#FCE8E8]/70 border border-[#F5C2C2] text-xs">
                  <div className="flex items-center justify-between">
                    <strong className="text-[#17211C]">{p.userName}</strong>
                    <span className="font-bold text-[#B91C1C]">{p.people_count} ppl</span>
                  </div>
                  <p className="text-[#4C5B53] mt-1">{p.message}</p>
                  {p.has_location && typeof p.latitude === 'number' && (
                    <button
                      type="button"
                      onClick={() =>
                        onViewLocation?.({
                          lat: p.latitude,
                          lng: p.longitude,
                          label: `Pickup: ${p.userName}`
                        })
                      }
                      className="mt-2 text-[11px] font-bold text-[#11442B] hover:underline cursor-pointer"
                    >
                      View Location &rarr;
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Live Activity Timeline */}
          <div className="card-warm p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4C5B53]">
              Live Activity
            </h3>
            <div className="space-y-2">
              {recentLogs.map((log) => (
                <div key={log.id} className="flex items-start gap-2 text-xs">
                  <span className="font-mono-tech text-[11px] text-[#7F9086] shrink-0 pt-0.5">
                    {formatClock(log.created_at)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#17211C] truncate">
                      {log.houseName || log.house_name}
                    </p>
                    <p className="text-[#4C5B53] truncate">{log.action}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t-2 border-[#D4A438]/40 px-2 py-1.5 shadow-[0_-8px_30px_rgba(17,68,43,0.1)]"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5 gap-1">
          {mobileTabs.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-active={isActive ? 'true' : 'false'}
                onClick={() => onNavigate(t.id)}
                className={`xmas-mobile-tab flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                  isActive
                    ? 'text-white bg-gradient-to-b from-[#11442B] to-[#1A5C3B]'
                    : 'text-[#4C5B53]'
                }`}
              >
                <Icon className={`w-4 h-4 mb-0.5 ${isActive ? 'text-[#F6D57A]' : ''}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
