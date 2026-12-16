import React from 'react';
import { MapPin, Navigation, Users, ArrowRight } from 'lucide-react';
import { Modal, StatusBadge } from '../ui/Primitives';
import { buildGoogleMapsDirUrl } from '../../lib/maps';

export function JoinCarolsModal({ open, onClose, snapshot, onViewOnMap }) {
  const cur = snapshot?.currentLocation;
  const house = cur?.house;
  const nextSchedule = snapshot?.todaySchedules?.find((s) => s.status === 'Scheduled') || null;
  const dirUrl = buildGoogleMapsDirUrl(cur?.latitude, cur?.longitude, house?.address);
  const participantCount = snapshot?.settings?.activeParticipantCount || 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Join the Carols"
      subtitle="Come straight to the group's current house"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-[#0F3D2E] text-white space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs uppercase tracking-wider font-bold text-[#F2D18A]">
              📍 Current Location
            </span>
            <StatusBadge status={cur?.status || 'AT HOUSE'} />
          </div>
          <p className="text-xs text-[#CBE0D6]">The group is currently at:</p>
          <h4 className="font-display text-2xl font-bold">{house?.name || 'Carol House'}</h4>
          <p className="text-sm text-[#E4EFEA] flex items-start gap-1.5">
            <MapPin className="w-4 h-4 text-[#F2D18A] shrink-0 mt-0.5" />
            <span>{house?.address}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3]">
            <p className="text-xs text-[#4E5D56] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#0F3D2E]" /> Participating
            </p>
            <p className="text-lg font-bold text-[#18211D] mt-0.5">{participantCount} people</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3]">
            <p className="text-xs text-[#4E5D56] flex items-center gap-1.5">
              <ArrowRight className="w-3.5 h-3.5 text-[#C9962D]" /> Next House
            </p>
            <p className="text-sm font-bold text-[#18211D] mt-1 truncate">
              {nextSchedule ? nextSchedule.house?.name : 'Final Stop Tonight'}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onViewOnMap?.();
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#E6DFD3] bg-white hover:bg-[#FAF7F2] font-bold text-sm text-[#18211D] cursor-pointer"
          >
            <MapPin className="w-4 h-4 text-[#0F3D2E]" />
            VIEW ON MAP
          </button>

          {dirUrl && (
            <a
              href={dirUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#C9962D] hover:bg-[#D8A437] font-bold text-sm text-[#1A1102]"
            >
              <Navigation className="w-4 h-4" />
              NAVIGATE THERE
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
