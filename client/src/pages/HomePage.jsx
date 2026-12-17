import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Maximize2,
  MapPin,
  MessageSquarePlus,
  Sparkles
} from 'lucide-react';
import { LiveCurrentHouseCard } from '../components/carols/LiveCurrentHouseCard';
import { InteractiveLeafletMap } from '../components/map/InteractiveLeafletMap';
import {
  CompletedHousesList,
  TomorrowScheduleCard,
  UpcomingHousesList
} from '../components/schedule/ScheduleViews';
import { GlobalFeedList } from '../components/community/CreatePostModal';
import { PickupRequestsPanel } from '../components/community/PickupRequestModal';
import { SantaSleighSky, WavingSantaMascot } from '../components/christmas/ChristmasTheme';
import { Modal } from '../components/ui/Primitives';
import { formatClock, formatDisplayDate } from '../lib/maps';

export function HomePage({
  snapshot,
  user,
  connectionState = 'connected',
  onNavigate,
  onJoinCarols,
  onNeedPickup,
  onOpenPostModal,
  onViewLocation,
  onSnapshotUpdate
}) {
  const [bannerZoomOpen, setBannerZoomOpen] = useState(false);

  const todayList = snapshot?.todaySchedules || [];
  const completedCount = todayList.filter((s) => s.status === 'Completed').length;
  const totalToday = todayList.length;
  const progressPct = totalToday > 0 ? Math.round((completedCount / totalToday) * 100) : 0;
  const nextHouse = todayList.find((s) => s.status === 'Scheduled') || null;
  const pinnedAnnouncements = (snapshot?.announcements || []).slice(0, 2);
  const churchName = snapshot?.settings?.churchName || "The Potter's Church";

  return (
    <div className="space-y-6">
      {/* 1. Animated Santa Sleigh Christmas Sky Strip */}
      <SantaSleighSky churchName={churchName} />

      {/* 2. Christmas Carols Showcase Banner Card (with uploaded banner) */}
      <section className="xmas-banner-frame rounded-3xl p-4 sm:p-6">
        <div className="grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-5 items-center">
          {/* Uploaded Carols Banner Poster (full uncropped view) */}
          <button
            type="button"
            onClick={() => setBannerZoomOpen(true)}
            className="group relative rounded-2xl overflow-hidden border-2 border-[#D4A438]/70 shadow-md bg-white cursor-pointer text-left"
            title="Click to enlarge Christmas Carols Banner"
          >
            <img
              src="/carols-banner.jpg"
              alt="Christmas Carols Service — Joy to the World Banner"
              className="w-full h-auto block object-contain transition-transform duration-300 group-hover:scale-[1.02]"
            />
          </button>

          {/* Festive Welcome & Quick Action CTAs */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#B91C1C]">
                <Sparkles className="w-3.5 h-3.5 text-[#C8962E]" />
                {formatDisplayDate(snapshot?.today)} &bull; {churchName}
              </span>
              <WavingSantaMascot />
            </div>

            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#11442B] leading-tight">
                Christmas Carols Service &amp; Live House Tracker
              </h2>
              <p className="text-sm text-[#4C5B53] mt-1.5 leading-relaxed">
                Find where the carolers are singing right now, get one-tap directions to the
                current house, and join the joy from anywhere.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('current')}
                className="xmas-btn-pop px-4 py-3 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs sm:text-sm font-extrabold shadow cursor-pointer"
              >
                WHERE ARE THE CAROLS?
              </button>
              <button
                type="button"
                onClick={onJoinCarols}
                className="xmas-btn-pop px-4 py-3 rounded-xl bg-[#11442B] hover:bg-[#1A5C3B] text-white text-xs sm:text-sm font-extrabold shadow cursor-pointer"
              >
                JOIN THE CAROLS
              </button>
              <button
                type="button"
                onClick={() => setBannerZoomOpen(true)}
                className="xmas-btn-pop inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl bg-[#FCF3DB] border border-[#D4A438]/60 text-[#7C5810] text-xs font-bold cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Enlarge Banner
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Pinned Announcements (Prominent) */}
      {pinnedAnnouncements.length > 0 && (
        <div className="space-y-2">
          {pinnedAnnouncements
            .filter((a) => a.is_pinned)
            .map((ann) => (
              <div
                key={ann.id}
                className="p-4 rounded-2xl bg-[#FCF3DB] border border-[#E8CC85] flex items-start gap-3 shadow-sm"
              >
                <div className="w-8 h-8 rounded-xl bg-[#C8962E] text-white grid place-items-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A6F14]">
                    📢 Pinned Announcement &bull; {ann.createdByName}
                  </p>
                  <p className="text-sm font-semibold text-[#17211C] mt-0.5">{ann.message}</p>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* 4. LIVE CURRENT HOUSE CARD */}
      {connectionState === 'offline' && (
        <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900">
          Offline mode: showing the last known carol location. Live updates will resume once reconnected.
        </div>
      )}
      <LiveCurrentHouseCard
        snapshot={snapshot}
        connectionState={connectionState}
        onJoinCarols={onJoinCarols}
        onOpenMap={() => onNavigate('map')}
        onNeedPickup={onNeedPickup}
      />

      {/* 5. Interactive Map Preview */}
      <div className="card-warm p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211C]">Live Carols Map</h3>
            <p className="text-xs text-[#4C5B53]">Current house, upcoming stops, and completed homes</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#11442B] hover:underline cursor-pointer"
          >
            Full Map <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <InteractiveLeafletMap
          currentLocation={snapshot?.currentLocation}
          todaySchedules={todayList}
          heightClass="h-64 sm:h-72"
        />
      </div>

      {/* 6. Next House + Today's Progress */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card-warm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#C8962E]">
              Next Scheduled House
            </span>
            {nextHouse && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#FCF3DB] text-[#9A6F14]">
                {nextHouse.planned_time}
              </span>
            )}
          </div>
          {nextHouse ? (
            <>
              <h3 className="font-display text-xl font-bold text-[#17211C]">
                {nextHouse.house?.name}
              </h3>
              <p className="text-sm text-[#4C5B53] flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-[#C8962E] shrink-0 mt-0.5" />
                <span>{nextHouse.house?.address}</span>
              </p>
            </>
          ) : (
            <p className="text-sm text-[#4C5B53]">All scheduled houses for today are finished.</p>
          )}
        </div>

        <div className="card-warm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#11442B]">
              Today&apos;s Progress
            </span>
            <span className="text-xs font-bold text-[#17211C]">
              {completedCount} of {totalToday} completed
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-[#F4ECE0] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#11442B] via-[#C8962E] to-[#B91C1C] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[#4C5B53]">
            <span>{progressPct}% of tonight&apos;s route</span>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="font-bold text-[#11442B] hover:underline cursor-pointer"
            >
              Full Schedule &rarr;
            </button>
          </div>
        </div>
      </div>

      {/* 7. Upcoming & Completed Houses */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card-warm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-[#17211C]">Coming Up</h3>
            <button
              type="button"
              onClick={() => onNavigate('upcoming')}
              className="text-xs font-bold text-[#11442B] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          <UpcomingHousesList
            todaySchedules={todayList}
            onViewOnMap={onViewLocation}
            limit={3}
          />
        </div>

        <div className="card-warm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-[#17211C] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#11442B]" /> Completed Houses
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('completed')}
              className="text-xs font-bold text-[#11442B] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          <CompletedHousesList
            todaySchedules={todayList}
            onViewOnMap={onViewLocation}
            limit={3}
          />
        </div>
      </div>

      {/* 8. Tomorrow's Schedule + Live Activity */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <TomorrowScheduleCard
          tomorrowDate={snapshot?.tomorrow}
          tomorrowSchedules={snapshot?.tomorrowSchedules || []}
          onViewOnMap={onViewLocation}
        />

        <div className="card-warm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#4C5B53]">
                Location History
              </p>
              <h3 className="font-display text-lg font-bold text-[#17211C]">Live Activity</h3>
            </div>
            <Calendar className="w-4 h-4 text-[#11442B]" />
          </div>
          <div className="space-y-2.5">
            {(snapshot?.activityLogs || []).slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex items-start gap-3 p-2.5 rounded-xl bg-[#FBF7F0] border border-[#E6DCCB]/70"
              >
                <span className="font-mono-tech text-xs font-semibold text-[#11442B] shrink-0 pt-0.5">
                  {formatClock(log.created_at)}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#17211C]">
                    {log.houseName || log.house_name}
                  </p>
                  <p className="text-xs text-[#4C5B53]">
                    {log.action} &bull; {log.coordinatorName || log.coordinator_name}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 9. Pickup Requests */}
      <div className="card-warm p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211C]">Pickup Requests</h3>
            <p className="text-xs text-[#4C5B53]">Members requesting a ride to join the carols</p>
          </div>
          <button
            type="button"
            onClick={onNeedPickup}
            className="xmas-btn-pop px-3 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold cursor-pointer"
          >
            Need a Pickup?
          </button>
        </div>
        <PickupRequestsPanel
          requests={snapshot?.pickupRequests || []}
          user={user}
          onViewLocation={onViewLocation}
          onStatusUpdated={onSnapshotUpdate}
          onRequestPickup={onNeedPickup}
          limit={3}
        />
      </div>

      {/* 10. Global Community Feed */}
      <div className="card-warm p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211C]">Global Community Feed</h3>
            <p className="text-xs text-[#4C5B53]">Public updates visible to all carolers</p>
          </div>
          <button
            type="button"
            onClick={onOpenPostModal}
            className="xmas-btn-pop inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#11442B] text-white text-xs font-bold cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Post Update
          </button>
        </div>
        <GlobalFeedList
          posts={snapshot?.posts || []}
          user={user}
          onViewLocation={onViewLocation}
          onPostDeleted={onSnapshotUpdate}
          limit={4}
        />
      </div>

      {/* Fullscreen Banner Lightbox Modal */}
      <Modal
        open={bannerZoomOpen}
        onClose={() => setBannerZoomOpen(false)}
        title="Christmas Carols Service Banner"
        subtitle="Joy to the World"
        maxWidth="max-w-xl"
      >
        <div className="rounded-2xl overflow-hidden border border-[#E6DCCB]">
          <img
            src="/carols-banner.jpg"
            alt="Christmas Carols Service Poster"
            className="w-full h-auto object-contain"
          />
        </div>
      </Modal>
    </div>
  );
}
