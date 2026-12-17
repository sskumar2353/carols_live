import React, { useState } from 'react';
import { Car, CheckCircle2, LocateFixed, Lock, MapPin, Share2, Users } from 'lucide-react';
import { Modal, StatusBadge, EmptyState } from '../ui/Primitives';
import { apiFetch, makeIdempotencyKey } from '../../lib/api';
import { formatTimeAgo, shareViaWhatsApp } from '../../lib/maps';

export function PickupRequestModal({ open, onClose, user, connectionState = 'connected', onOpenAuth, onSuccess }) {
  const [message, setMessage] = useState('');
  const [peopleCount, setPeopleCount] = useState(1);
  const [coords, setCoords] = useState(null);
  const [alsoPost, setAlsoPost] = useState(true);
  const [gpsStatus, setGpsStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const isOffline = connectionState === 'offline';

  function handleShareLocation() {
    setError('');
    if (!navigator.geolocation) {
      setGpsStatus('GPS is not supported on this browser.');
      return;
    }
    setGpsStatus('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        setCoords({ lat, lng });
        setGpsStatus(`Location attached (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
      },
      () => {
        setGpsStatus('Location permission declined. You can still describe your landmark.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/pickups', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({
          message,
          people_count: Number(peopleCount) || 1,
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          alsoPostToFeed: alsoPost
        })
      });
      setMessage('');
      setPeopleCount(1);
      setCoords(null);
      setGpsStatus('');
      onSuccess?.(res.snapshot);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Need a Pickup?"
      subtitle="Publicly ask the group for a ride to the carols"
    >
      {!user ? (
        <div className="space-y-4 text-center py-2">
          <p className="text-sm text-[#4E5D56]">
            Please register or sign in with your name and mobile number so others know who to pick up.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth?.('register');
            }}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] hover:bg-[#175742] text-white font-bold text-sm cursor-pointer"
          >
            Quick Register / Sign In
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1.5">
              Number of People
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={peopleCount}
              onChange={(e) => setPeopleCount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm font-medium focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1.5">
              Pickup Message & Landmark
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Can someone pick us up near Kukatpally Metro Pillar 12?"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] space-y-2">
            <button
              type="button"
              onClick={handleShareLocation}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#0F3D2E]/25 bg-white hover:bg-[#E4EFEA] text-[#0F3D2E] font-bold text-xs cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
              {coords ? 'Update My Current Location' : 'Share My Current GPS (Staff Only View)'}
            </button>
            <p className="text-[11px] text-[#4E5D56] text-center">
              GPS coordinates are visible only to authorized coordinators/admin and auto-cleared after completion.
            </p>
            {gpsStatus && <p className="text-xs text-[#0F3D2E] font-semibold text-center">{gpsStatus}</p>}
          </div>

          <label className="flex items-center gap-2 text-xs text-[#4E5D56] cursor-pointer">
            <input
              type="checkbox"
              checked={alsoPost}
              onChange={(e) => setAlsoPost(e.target.checked)}
              className="rounded border-[#E6DFD3] accent-[#0F3D2E]"
            />
            Also announce this pickup need in the Global Community Feed (without exact GPS)
          </label>

          {error && <p className="text-xs text-[#B8322E] font-semibold">{error}</p>}
          {isOffline && (
            <p className="text-xs text-amber-800 font-semibold">
              Offline mode: pickup submissions are disabled until reconnected.
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || isOffline}
            className="w-full py-3.5 rounded-xl bg-[#B8322E] hover:bg-[#9E2824] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Submit Pickup Request'}
          </button>
        </form>
      )}
    </Modal>
  );
}

const ACTIVE_PICKUP_STATUSES = ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'pending'];

export function PickupRequestsPanel({
  requests = [],
  user,
  onViewLocation,
  onStatusUpdated,
  onRequestPickup,
  limit = null
}) {
  const items = limit ? requests.slice(0, limit) : requests;
  const isStaff = user && (user.role === 'coordinator' || user.role === 'admin');

  async function updateStatus(reqItem, nextStatus) {
    const res = await apiFetch(`/api/pickups/${reqItem.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus })
    });
    onStatusUpdated?.(res.snapshot);
  }

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <EmptyState
          icon={Car}
          title="No pickup requests right now"
          description="Anyone needing transportation can tap Need a Pickup? to share their landmark."
          action={
            onRequestPickup && (
              <button
                type="button"
                onClick={onRequestPickup}
                className="px-4 py-2 rounded-xl bg-[#B8322E] text-white text-xs font-bold cursor-pointer"
              >
                Need a Pickup?
              </button>
            )
          }
        />
      ) : (
        items.map((reqItem) => {
          const isRequester = user && Number(user.id) === Number(reqItem.user_id);
          const isOpen = ACTIVE_PICKUP_STATUSES.includes(reqItem.status);
          return (
            <div
              key={reqItem.id}
              className={`p-4 rounded-2xl border ${
                isOpen
                  ? 'bg-[#FFFDF9] border-[#F2C7C5]'
                  : 'bg-[#FAF7F2]/70 border-[#E6DFD3] opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#B8322E]">
                      NEED PICKUP
                    </span>
                    <StatusBadge status={reqItem.status} />
                  </div>
                  <p className="font-bold text-sm text-[#18211D] mt-1">{reqItem.userName}</p>
                  <p className="text-xs text-[#4E5D56] flex items-center gap-1 mt-0.5">
                    <Users className="w-3.5 h-3.5" />
                    {reqItem.people_count} {reqItem.people_count === 1 ? 'person' : 'people'} &bull;{' '}
                    {formatTimeAgo(reqItem.created_at)}
                    {reqItem.handledByName && ` • Assigned: ${reqItem.handledByName}`}
                  </p>
                </div>
              </div>

              <p className="text-sm text-[#18211D] mt-2">“{reqItem.message}”</p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {reqItem.has_location && typeof reqItem.latitude === 'number' && (
                  <button
                    type="button"
                    onClick={() =>
                      onViewLocation?.({
                        lat: reqItem.latitude,
                        lng: reqItem.longitude,
                        label: `Pickup: ${reqItem.userName} (${reqItem.people_count} people)`
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-semibold cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    VIEW LOCATION
                  </button>
                )}

                {reqItem.locationRestricted && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] text-[11px] text-[#4E5D56]">
                    <Lock className="w-3 h-3" />
                    GPS visible to Coordinators
                  </span>
                )}

                <button
                  type="button"
                  onClick={() =>
                    shareViaWhatsApp({
                      title: '🚗 Pickup Request — Christmas Carols',
                      message: `${reqItem.userName} (${reqItem.people_count} people): "${reqItem.message}"`
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6DFD3] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#18211D] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#0F3D2E]" />
                  Share
                </button>

                {isStaff && (
                  <select
                    value={reqItem.status}
                    onChange={(e) => updateStatus(reqItem, e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-[#E6DFD3] bg-white text-xs font-bold text-[#18211D] cursor-pointer"
                  >
                    <option value="REQUESTED">REQUESTED</option>
                    <option value="ACCEPTED">ACCEPTED</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="CANCELLED">CANCELLED</option>
                  </select>
                )}

                {!isStaff && isRequester && isOpen && (
                  <button
                    type="button"
                    onClick={() => updateStatus(reqItem, 'CANCELLED')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6DFD3] bg-white hover:bg-[#FAF7F2] text-xs font-semibold text-[#B8322E] cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Cancel Request
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
