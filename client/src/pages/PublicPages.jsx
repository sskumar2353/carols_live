import React, { useState } from 'react';
import {
  Bell,
  Car,
  LayoutDashboard,
  LogOut,
  MessageSquarePlus,
  Pin,
  Shield,
  Trash2
} from 'lucide-react';
import { LiveCurrentHouseCard } from '../components/carols/LiveCurrentHouseCard';
import { InteractiveLeafletMap } from '../components/map/InteractiveLeafletMap';
import {
  CompletedHousesList,
  ScheduleBoard,
  TomorrowScheduleCard,
  UpcomingHousesList
} from '../components/schedule/ScheduleViews';
import { GlobalFeedList } from '../components/community/CreatePostModal';
import { PickupRequestsPanel } from '../components/community/PickupRequestModal';
import { AuthPanels } from '../components/auth/AuthPanels';
import { SectionHeader } from '../components/ui/Primitives';
import { apiFetch, setStoredToken } from '../lib/api';
import { formatTimeAgo } from '../lib/maps';

export function CurrentLocationPage({
  snapshot,
  connectionState = 'connected',
  onJoinCarols,
  onNavigate,
  onNeedPickup
}) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="📍 Current Carol Location"
        subtitle="Live house, status, and instant navigation"
      />
      <LiveCurrentHouseCard
        snapshot={snapshot}
        connectionState={connectionState}
        onJoinCarols={onJoinCarols}
        onOpenMap={() => onNavigate('map')}
        onNeedPickup={onNeedPickup}
      />
      <div className="card-warm p-5">
        <InteractiveLeafletMap
          currentLocation={snapshot?.currentLocation}
          todaySchedules={snapshot?.todaySchedules || []}
          heightClass="h-80"
        />
      </div>
    </div>
  );
}

export function MapPage({ snapshot, focusPoint, onClearFocus }) {
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Live Carols Map"
        subtitle="Current beacon, completed stops, upcoming houses, and your GPS"
        action={
          focusPoint && (
            <button
              type="button"
              onClick={onClearFocus}
              className="px-3 py-1.5 rounded-xl bg-[#F2ECE2] text-xs font-bold text-[#18211D] cursor-pointer"
            >
              Reset to Current House
            </button>
          )
        }
      />
      <div className="card-warm p-4 sm:p-5">
        <InteractiveLeafletMap
          currentLocation={snapshot?.currentLocation}
          todaySchedules={snapshot?.todaySchedules || []}
          focusPoint={focusPoint}
          heightClass="h-[62vh] min-h-[380px]"
        />
      </div>
    </div>
  );
}

export function SchedulePage({ snapshot, onViewLocation }) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Carol Schedule"
        subtitle="Organized by Today, Tomorrow, and upcoming evenings"
      />
      <ScheduleBoard snapshot={snapshot} onViewOnMap={onViewLocation} />
    </div>
  );
}

export function CompletedHousesPage({ snapshot, onViewLocation }) {
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Completed Houses"
        subtitle="Homes visited so far today"
      />
      <div className="card-warm p-5">
        <CompletedHousesList
          todaySchedules={snapshot?.todaySchedules || []}
          onViewOnMap={onViewLocation}
        />
      </div>
    </div>
  );
}

export function UpcomingHousesPage({ snapshot, onViewLocation }) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Upcoming Houses"
        subtitle="Next houses in today's route and tomorrow's plan"
      />
      <div className="card-warm p-5">
        <UpcomingHousesList
          todaySchedules={snapshot?.todaySchedules || []}
          onViewOnMap={onViewLocation}
        />
      </div>
      <TomorrowScheduleCard
        tomorrowDate={snapshot?.tomorrow}
        tomorrowSchedules={snapshot?.tomorrowSchedules || []}
        onViewOnMap={onViewLocation}
      />
    </div>
  );
}

export function CommunityPage({
  snapshot,
  user,
  connectionState = 'connected',
  onOpenPostModal,
  onNeedPickup,
  onViewLocation,
  onSnapshotUpdate
}) {
  const isOffline = connectionState === 'offline';
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Global Community Feed"
        subtitle="Public group coordination board — no private messaging"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isOffline}
              onClick={onNeedPickup}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#B8322E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Car className="w-3.5 h-3.5" />
              Need Pickup
            </button>
            <button
              type="button"
              disabled={isOffline}
              onClick={onOpenPostModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              New Post
            </button>
          </div>
        }
      />

      <GlobalFeedList
        posts={snapshot?.posts || []}
        user={user}
        onViewLocation={onViewLocation}
        onPostDeleted={onSnapshotUpdate}
      />
    </div>
  );
}

export function PickupsPage({
  snapshot,
  user,
  connectionState = 'connected',
  onNeedPickup,
  onViewLocation,
  onSnapshotUpdate
}) {
  const isOffline = connectionState === 'offline';
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Pickup Requests"
        subtitle="Public transportation requests from members joining late"
        action={
          <button
            type="button"
            disabled={isOffline}
            onClick={onNeedPickup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B8322E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Car className="w-3.5 h-3.5" />
            Need a Pickup?
          </button>
        }
      />
      <PickupRequestsPanel
        requests={snapshot?.pickupRequests || []}
        user={user}
        onViewLocation={onViewLocation}
        onStatusUpdated={onSnapshotUpdate}
        onRequestPickup={onNeedPickup}
      />
    </div>
  );
}

export function AnnouncementsPage({
  snapshot,
  user,
  connectionState = 'connected',
  onSnapshotUpdate
}) {
  const isStaff = user && (user.role === 'coordinator' || user.role === 'admin');
  const isOffline = connectionState === 'offline';
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState('IMPORTANT');
  const [status, setStatus] = useState('PUBLISHED');
  const [isPinned, setIsPinned] = useState(true);
  const [error, setError] = useState('');

  async function postAnnouncement(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, message, priority, status, is_pinned: isPinned })
      });
      setTitle('');
      setMessage('');
      onSnapshotUpdate?.(res.snapshot);
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateAnn(ann, patch) {
    try {
      const res = await apiFetch(`/api/announcements/${ann.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      onSnapshotUpdate?.(res.snapshot);
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteAnn(id) {
    try {
      const res = await apiFetch(`/api/announcements/${id}`, { method: 'DELETE' });
      onSnapshotUpdate?.(res.snapshot);
    } catch (err) {
      setError(err.message);
    }
  }

  const displayedAnnouncements =
    isStaff && snapshot?.manageAnnouncements
      ? snapshot.manageAnnouncements
      : snapshot?.announcements || [];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Official Announcements"
        subtitle="Updates from the Carol Coordinators and Admin"
      />

      {isStaff && (
        <form onSubmit={postAnnouncement} className="card-warm p-5 space-y-3">
          <label className="block text-xs font-bold uppercase tracking-wider text-[#0F3D2E]">
            Create Announcement
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (Optional, e.g. Route Timing Update)"
            className="w-full px-3.5 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
          />
          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. Today's carols will start at 7:00 PM."
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
            required
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-bold"
            >
              <option value="NORMAL">Priority: NORMAL</option>
              <option value="IMPORTANT">Priority: IMPORTANT</option>
              <option value="URGENT">Priority: URGENT</option>
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-bold"
            >
              <option value="PUBLISHED">Publish Now</option>
              <option value="DRAFT">Save as Draft</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#18211D] cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="accent-[#C9962D]"
              />
              Pin announcement to Home page
            </label>
            <button
              type="submit"
              disabled={isOffline}
              className="px-4 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {status === 'DRAFT' ? 'Save Draft' : 'Publish Announcement'}
            </button>
          </div>
          {error && <p className="text-xs text-[#B8322E]">{error}</p>}
        </form>
      )}

      <div className="space-y-3">
        {displayedAnnouncements.map((ann) => (
          <div
            key={ann.id}
            className={`p-4 rounded-2xl border ${
              ann.is_pinned
                ? 'bg-[#FBF3DF] border-[#ECD59B]'
                : 'bg-white border-[#E6DFD3]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <Bell className="w-4 h-4 text-[#C9962D]" />
                <span className="font-bold text-xs uppercase tracking-wider text-[#9A6F14]">
                  {ann.is_pinned ? 'Pinned Announcement' : 'Announcement'} &bull; {ann.priority}
                </span>
                {ann.status && ann.status !== 'PUBLISHED' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-200 text-stone-700">
                    {ann.status}
                  </span>
                )}
                <span className="text-xs text-[#4E5D56]">
                  &bull; {ann.createdByName} &bull; {formatTimeAgo(ann.created_at)}
                </span>
              </div>

              {isStaff && (
                <div className="flex items-center gap-1 flex-wrap">
                  {ann.status === 'DRAFT' && (
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => updateAnn(ann, { status: 'PUBLISHED' })}
                      className="px-2 py-1 rounded-lg bg-[#0F3D2E] text-white text-[11px] font-bold cursor-pointer"
                    >
                      Publish
                    </button>
                  )}
                  {ann.status === 'PUBLISHED' && (
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => updateAnn(ann, { status: 'ARCHIVED' })}
                      className="px-2 py-1 rounded-lg border border-[#E6DFD3] bg-white text-[11px] font-semibold cursor-pointer"
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() => updateAnn(ann, { is_pinned: !ann.is_pinned })}
                    className="p-1.5 rounded-lg bg-white/80 border border-[#E6DFD3] text-[#0F3D2E] cursor-pointer"
                    title={ann.is_pinned ? 'Unpin' : 'Pin'}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() => deleteAnn(ann.id)}
                    className="p-1.5 rounded-lg bg-white/80 border border-[#E6DFD3] text-[#B8322E] cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
            {ann.title && <p className="text-sm font-bold text-[#18211D] mt-1.5">{ann.title}</p>}
            <p className="text-sm text-[#18211D] mt-1 font-medium">{ann.message}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProfilePage({ user, onAuthenticated, onLogout, onNavigate }) {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Your Profile & Access"
        subtitle="Manage your registration, carol participation, and role dashboards"
      />

      {user ? (
        <div className="space-y-4">
          <div className="card-warm p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-[#E4EFEA] text-[#0F3D2E]">
                  Role: {user.role}
                </span>
                <h3 className="font-display text-2xl font-bold text-[#18211D] mt-2">{user.name}</h3>
                <p className="text-sm font-mono-tech text-[#4E5D56]">{user.mobile}</p>
              </div>
              <button
                type="button"
                onClick={() => onLogout?.()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-bold text-[#B8322E] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>

            {(user.role === 'coordinator' || user.role === 'admin') && (
              <div className="pt-3 border-t border-[#E6DFD3] flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('coordinator')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  Open Coordinator Dashboard
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#18211D] text-white text-xs font-bold cursor-pointer"
                  >
                    <Shield className="w-4 h-4" />
                    Open Admin Console
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <AuthPanels onAuthenticated={onAuthenticated} />
      )}
    </div>
  );
}
