import React from 'react';
import { MapPin, Navigation, Users, Clock, UserCheck, ExternalLink, Phone } from 'lucide-react';
import { StatusBadge } from '../ui/Primitives';
import { buildGoogleMapsDirUrl, buildGoogleMapsViewUrl, formatTimeAgo } from '../../lib/maps';

export function LiveCurrentHouseCard({
  snapshot,
  onJoinCarols,
  onOpenMap,
  onNeedPickup,
  compact = false
}) {
  const cur = snapshot?.currentLocation;
  const house = cur?.house;
  const dirUrl = buildGoogleMapsDirUrl(cur?.latitude, cur?.longitude, house?.address, house?.mapsUrl);
  const viewUrl = buildGoogleMapsViewUrl(cur?.latitude, cur?.longitude, house?.address, house?.mapsUrl);
  const participantCount = snapshot?.settings?.activeParticipantCount || 0;
  const isStandby = cur?.status === 'STARTING SOON';

  return (
    <section className="hero-pine text-white rounded-3xl p-5 sm:p-7 shadow-xl border border-[#1E5944] relative overflow-hidden">
      {/* Top LIVE Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div
          className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold tracking-wider uppercase shadow ${
            isStandby ? 'bg-[#C8962E] text-[#1A1102]' : 'bg-[#B8322E] text-white'
          }`}
        >
          {!isStandby && <span className="w-2 h-2 rounded-full bg-white live-pulse-dot" />}
          {isStandby ? 'CAROLS SCHEDULED' : 'LIVE NOW • WE ARE HERE'}
        </div>
        <StatusBadge status={cur?.status || 'AT HOUSE'} pulse={cur?.status === 'AT HOUSE'} />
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
          {house?.name || 'Christmas Carols Starting Soon'}
        </h2>

        {house?.hostName && house.hostName !== house.name && (
          <p className="text-sm text-[#D6E7DF] font-medium">Host: {house.hostName}</p>
        )}

        <div className="flex items-start gap-2 text-sm sm:text-base text-[#EAF4EF] pt-1">
          <MapPin className="w-4 h-4 text-[#F2D18A] shrink-0 mt-1" />
          <span>{house?.address || 'Location will be updated shortly'}</span>
        </div>

        {house?.contact && (
          <p className="text-xs text-[#F2D18A] font-semibold flex items-center gap-1.5 pt-0.5">
            <Phone className="w-3.5 h-3.5" />
            Host Contact (Admin/Coordinator only): {house.contact}
          </p>
        )}

        {cur?.note && (
          <div className="mt-3 px-3.5 py-2.5 rounded-2xl bg-white/10 border border-white/15 text-sm text-[#FFF7E2]">
            {cur.note}
          </div>
        )}
      </div>

      {/* Metadata strip */}
      <div className="mt-4 pt-4 border-t border-white/15 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#CBE0D6]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#F2D18A]" />
          {formatTimeAgo(cur?.updated_at)}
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
        {dirUrl && (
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
          {viewUrl && (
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
