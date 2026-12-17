import React from 'react';
import {
  MapPin,
  Navigation,
  Users,
  Clock,
  UserCheck,
  ExternalLink,
  Phone,
  Share2,
  PauseCircle,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { StatusBadge } from '../ui/Primitives';
import {
  buildGoogleMapsDirUrl,
  buildGoogleMapsViewUrl,
  formatTimeAgo,
  shareViaWhatsApp
} from '../../lib/maps';

export function LiveCurrentHouseCard({
  snapshot,
  onJoinCarols,
  onOpenMap,
  onNeedPickup,
  connectionState = 'connected',
  compact = false
}) {
  const cur = snapshot?.currentLocation;
  const event = snapshot?.activeEvent;
  const house = cur?.house;
  const timezone = snapshot?.timezone || 'Asia/Kolkata';

  const eventStatus = event?.status || (cur?.status === 'STARTING SOON' ? 'UPCOMING' : 'LIVE');
  const dirUrl = buildGoogleMapsDirUrl(cur?.latitude, cur?.longitude, house?.address, house?.mapsUrl);
  const viewUrl = buildGoogleMapsViewUrl(cur?.latitude, cur?.longitude, house?.address, house?.mapsUrl);
  const participantCount = snapshot?.settings?.activeParticipantCount || 0;

  const isOffline = connectionState === 'offline';
  const isStandby = eventStatus === 'UPCOMING' || cur?.status === 'STARTING SOON';
  const isPaused = eventStatus === 'PAUSED' || cur?.status === 'BREAK';
  const isCompleted = eventStatus === 'COMPLETED' || cur?.status === 'COMPLETED FOR TODAY';
  const isCancelled = eventStatus === 'CANCELLED';

  let headlineBanner = 'LIVE NOW • WE ARE HERE';
  let bannerClass = 'bg-[#B8322E] text-white';
  let showLiveDot = !isOffline;

  if (isOffline) {
    headlineBanner = 'OFFLINE • LAST KNOWN LOCATION';
    bannerClass = 'bg-amber-400 text-[#1A1102]';
    showLiveDot = false;
  } else if (isCancelled) {
    headlineBanner = "TODAY'S CAROLS CANCELLED";
    bannerClass = 'bg-stone-200 text-stone-800';
    showLiveDot = false;
  } else if (isCompleted) {
    headlineBanner = 'CAROLS COMPLETED FOR TODAY';
    bannerClass = 'bg-[#E4EFEA] text-[#0F3D2E]';
    showLiveDot = false;
  } else if (isPaused) {
    headlineBanner = 'CAROLS TEMPORARILY PAUSED';
    bannerClass = 'bg-amber-400 text-[#1A1102]';
    showLiveDot = false;
  } else if (isStandby) {
    const startClock = event?.start_time ? event.start_time.slice(0, 5) : '6:30 PM';
    headlineBanner = `CHRISTMAS HOME CAROLS • STARTS AT ${startClock}`;
    bannerClass = 'bg-[#C8962E] text-[#1A1102]';
    showLiveDot = false;
  }

  function handleWhatsAppShare() {
    const placeLine = house?.name
      ? `Currently at: ${house.name}\nAddress: ${house.address}${dirUrl ? `\nDirections: ${dirUrl}` : ''}`
      : `Join ${snapshot?.settings?.churchName || "The Potter's Church"} Christmas Carols Live!`;
    shareViaWhatsApp({
      title: `🎄 ${snapshot?.settings?.churchName || "The Potter's Church"} — Christmas Carols`,
      message: `${headlineBanner}\n${placeLine}`
    });
  }

  return (
    <section className="hero-pine text-white rounded-3xl p-5 sm:p-7 shadow-xl border border-[#1E5944] relative overflow-hidden">
      {/* Top LIVE Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div
          className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold tracking-wider uppercase shadow ${bannerClass}`}
        >
          {showLiveDot && <span className="w-2 h-2 rounded-full bg-white live-pulse-dot" />}
          {isPaused && <PauseCircle className="w-3.5 h-3.5" />}
          {isCompleted && <CheckCircle2 className="w-3.5 h-3.5" />}
          {isCancelled && <XCircle className="w-3.5 h-3.5" />}
          {headlineBanner}
        </div>
        <StatusBadge status={isCancelled ? 'CANCELLED' : cur?.status || 'STARTING SOON'} pulse={showLiveDot && cur?.status === 'AT HOUSE'} />
      </div>

      {/* Main House Info */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <img
            src="/tpc-logo.png"
            alt="The Potter's Church"
            className="w-6 h-6 object-contain mix-blend-screen opacity-95"
          />
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#F2D18A]">
            {snapshot?.settings?.churchName || "The Potter's Church"} &bull; Where Are The Carols Now?
          </p>
        </div>

        <h2 className="font-display text-2xl sm:text-4xl font-bold text-white leading-tight">
          {isCancelled
            ? "Today's carols have been cancelled"
            : isCompleted
            ? 'Carols completed for today'
            : house?.name || 'Christmas Home Carols Starting Soon'}
        </h2>

        {!isCancelled && !isCompleted && house?.hostName && house.hostName !== house.name && (
          <p className="text-sm text-[#D6E7DF] font-medium">Host: {house.hostName}</p>
        )}

        {!isCancelled && (
          <div className="flex items-start gap-2 text-sm sm:text-base text-[#EAF4EF] pt-1">
            <MapPin className="w-4 h-4 text-[#F2D18A] shrink-0 mt-1" />
            <span>
              {house?.address ||
                event?.area_label ||
                'First carol house location will be published once the group starts.'}
            </span>
          </div>
        )}

        {house?.contact && (
          <p className="text-xs text-[#F2D18A] font-semibold flex items-center gap-1.5 pt-0.5">
            <Phone className="w-3.5 h-3.5" />
            Host Contact (Admin/Coordinator only): {house.contact}
          </p>
        )}

        {(event?.cancel_reason || event?.pause_reason || cur?.note) && (
          <div className="mt-3 px-3.5 py-2.5 rounded-2xl bg-white/10 border border-white/15 text-sm text-[#FFF7E2]">
            {isCancelled
              ? `Reason: ${event.cancel_reason}`
              : isPaused && event?.pause_reason
              ? `Paused: ${event.pause_reason}`
              : cur?.note}
          </div>
        )}
      </div>

      {/* Metadata strip */}
      <div className="mt-4 pt-4 border-t border-white/15 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#CBE0D6]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#F2D18A]" />
          {formatTimeAgo(cur?.updated_at)} ({timezone})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-[#F2D18A]" />
          Updated by {cur?.coordinatorName || 'Coordinator'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-[#F2D18A]" />
          {participantCount} caroling now
        </span>
      </div>

      {/* Primary Action Buttons */}
      <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
        {dirUrl && !isCancelled && (
          <a
            href={dirUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="xmas-btn-pop flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-[#D4A438] hover:bg-[#E0B34C] text-[#1A1102] font-extrabold text-sm sm:text-base shadow-lg transition"
          >
            <Navigation className="w-4 h-4" />
            NAVIGATE TO CURRENT HOUSE
          </a>
        )}

        <button
          type="button"
          onClick={onJoinCarols}
          className="xmas-btn-pop inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-white hover:bg-[#FBF7F0] text-[#11442B] font-extrabold text-sm sm:text-base shadow transition cursor-pointer"
        >
          JOIN CAROLS
        </button>
      </div>

      {!compact && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {viewUrl && !isCancelled && (
            <a
              href={viewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in Maps
            </a>
          )}
          {onOpenMap && (
            <button
              type="button"
              onClick={onOpenMap}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              View Full Map
            </button>
          )}
          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366]/90 hover:bg-[#25D366] text-xs font-bold text-[#072613] cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share on WhatsApp
          </button>
          {onNeedPickup && (
            <button
              type="button"
              onClick={onNeedPickup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#B8322E]/85 hover:bg-[#B8322E] text-xs font-semibold text-white cursor-pointer"
            >
              Need a Pickup?
            </button>
          )}
        </div>
      )}
    </section>
  );
}
