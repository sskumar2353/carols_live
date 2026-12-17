import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  LocateFixed,
  LogOut,
  MapPin,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  SkipForward
} from 'lucide-react';
import { InteractiveLeafletMap } from '../components/map/InteractiveLeafletMap';
import { PickupRequestsPanel } from '../components/community/PickupRequestModal';
import { ScheduleBoard } from '../components/schedule/ScheduleViews';
import { ConfirmModal, Modal, SectionHeader, StatusBadge } from '../components/ui/Primitives';
import { apiFetch, makeIdempotencyKey } from '../lib/api';

const STATUS_OPTIONS = ['AT HOUSE', 'MOVING', 'BREAK', 'COMPLETED FOR TODAY'];

export function CoordinatorDashboardPage({
  snapshot,
  user,
  connectionState = 'connected',
  onSnapshotUpdate,
  onViewLocation,
  onNavigate,
  onLogout
}) {
  const isOffline = connectionState === 'offline';
  const [updateOpen, setUpdateOpen] = useState(false);
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [activeSubView, setActiveSubView] = useState('controls'); // controls | schedule | pickups

  // Update current house form state
  const [mode, setMode] = useState('existing'); // existing | new
  const [selectedHouseId, setSelectedHouseId] = useState(snapshot?.currentLocation?.house_id || '');
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [lat, setLat] = useState(snapshot?.currentLocation?.latitude ?? 17.4985);
  const [lng, setLng] = useState(snapshot?.currentLocation?.longitude ?? 78.4079);
  const [status, setStatus] = useState(snapshot?.currentLocation?.status || 'AT HOUSE');
  const [note, setNote] = useState('');
  const [gpsMsg, setGpsMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Quick announcement
  const [annMsg, setAnnMsg] = useState('');
  const [annPinned, setAnnPinned] = useState(true);

  // Exception / Pause controls
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [skipTarget, setSkipTarget] = useState(null);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState(snapshot?.tomorrow || snapshot?.today || '');
  const [rescheduleTime, setRescheduleTime] = useState('8:00 PM');
  const [rescheduleReason, setRescheduleReason] = useState('');

  if (!user || (user.role !== 'coordinator' && user.role !== 'admin')) {
    return (
      <div className="card-warm p-6 text-center space-y-3">
        <h2 className="font-display text-xl font-bold">Coordinator Access Required</h2>
        <p className="text-sm text-[#4E5D56]">
          Only the 5 authorized Carol Coordinators or Admin can access this dashboard.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="px-4 py-2.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
        >
          Sign In as Coordinator
        </button>
      </div>
    );
  }

  const cur = snapshot?.currentLocation;
  const activeEvent = snapshot?.activeEvent;
  const isPaused = activeEvent?.status === 'PAUSED';
  const nextHouse = snapshot?.todaySchedules?.find((s) => s.status === 'Scheduled') || null;
  const pendingPickups = (snapshot?.pickupRequests || []).filter((p) =>
    ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'pending'].includes(p.status)
  );

  function openUpdateModal() {
    setSelectedHouseId(cur?.house_id || snapshot?.houses?.[0]?.id || '');
    setLat(cur?.latitude ?? 17.4985);
    setLng(cur?.longitude ?? 78.4079);
    setStatus(cur?.status || 'AT HOUSE');
    setNote(cur?.note || '');
    setFeedback('');
    setGpsMsg('');
    setUpdateOpen(true);
  }

  function handleSelectExistingHouse(houseId) {
    setSelectedHouseId(houseId);
    const found = (snapshot?.houses || []).find((h) => Number(h.id) === Number(houseId));
    if (found) {
      setLat(found.latitude);
      setLng(found.longitude);
    }
  }

  function grabCurrentGps() {
    if (!navigator.geolocation) {
      setGpsMsg('GPS not supported on this device.');
      return;
    }
    setGpsMsg('Acquiring GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const nextLng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        setLat(nextLat);
        setLng(nextLng);
        setGpsMsg(`GPS locked (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})`);
      },
      () => setGpsMsg('GPS permission denied. Tap the map to place pin.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSaveCurrentHouse(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      const payload =
        mode === 'existing'
          ? {
              house_id: Number(selectedHouseId),
              latitude: lat,
              longitude: lng,
              status,
              note
            }
          : {
              newHouse: {
                name: newName,
                hostName: newName,
                address: newAddress,
                latitude: lat,
                longitude: lng
              },
              latitude: lat,
              longitude: lng,
              status,
              note
            };
      const res = await apiFetch('/api/carols/current', {
        method: 'PUT',
        headers: { 'X-Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify(payload)
      });
      onSnapshotUpdate?.(res.snapshot);
      setUpdateOpen(false);
      setFeedback('Live location updated for all carolers!');
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkCompleted() {
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch('/api/carols/mark-completed', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({})
      });
      onSnapshotUpdate?.(res.snapshot);
      setFeedback(`Marked ${cur?.house?.name} as Completed!`);
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveNext() {
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch('/api/carols/move-next', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': makeIdempotencyKey() },
        body: JSON.stringify({})
      });
      onSnapshotUpdate?.(res.snapshot);
      setFeedback(
        res.finished
          ? "All of today's scheduled houses are complete!"
          : `Moved group to ${res.snapshot.currentLocation?.house?.name}!`
      );
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePauseEvent({ reason }) {
    if (!activeEvent) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/events/${activeEvent.id}/pause`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      onSnapshotUpdate?.(res.snapshot);
      setPauseModalOpen(false);
      setFeedback(`Event paused: ${reason}`);
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeEvent() {
    if (!activeEvent) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/events/${activeEvent.id}/resume`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      onSnapshotUpdate?.(res.snapshot);
      setFeedback('Carol event resumed!');
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipHouse({ reason }) {
    if (!skipTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/carols/schedules/${skipTarget.id}/skip`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      onSnapshotUpdate?.(res.snapshot);
      setSkipTarget(null);
      setFeedback(`Skipped ${skipTarget.house?.name}.`);
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRescheduleSubmit(e) {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/carols/schedules/${rescheduleTarget.id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({
          newDate: rescheduleDate,
          newTime: rescheduleTime,
          reason: rescheduleReason
        })
      });
      onSnapshotUpdate?.(res.snapshot);
      setRescheduleTarget(null);
      setRescheduleReason('');
      setFeedback(`Rescheduled ${rescheduleTarget.house?.name}.`);
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishAnnouncement(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({ message: annMsg, is_pinned: annPinned })
      });
      onSnapshotUpdate?.(res.snapshot);
      setAnnMsg('');
      setAnnounceOpen(false);
      setFeedback('Announcement published!');
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Coordinator Command Deck"
        subtitle={`Fast mobile controls • Signed in as ${user.name}`}
        action={
          <button
            type="button"
            onClick={onLogout}
            className="xmas-btn-pop inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#F5C2C2] bg-[#FCE8E8] hover:bg-[#FAD4D4] text-[#B91C1C] text-xs font-bold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        }
      />

      {isOffline && (
        <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900">
          Offline: Live update actions are disabled to prevent conflicting state changes. Reconnect to continue.
        </div>
      )}

      {feedback && (
        <div className="px-4 py-3 rounded-2xl bg-[#E4EFEA] border border-[#C1DDD0] text-sm font-bold text-[#0F3D2E]">
          {feedback}
        </div>
      )}

      {/* Active House Summary Card */}
      <div className="hero-pine text-white rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#F2D18A]">
            Currently Active House
          </span>
          <StatusBadge status={cur?.status || 'AT HOUSE'} pulse />
        </div>
        <h3 className="font-display text-2xl font-bold">{cur?.house?.name}</h3>
        <p className="text-xs text-[#D6E7DF]">{cur?.house?.address}</p>

        {/* Speed Action Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy || isOffline}
            onClick={openUpdateModal}
            className="py-3.5 px-4 rounded-2xl bg-[#C9962D] hover:bg-[#D8A437] text-[#1A1102] font-extrabold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
          >
            UPDATE CURRENT HOUSE
          </button>

          <button
            type="button"
            disabled={busy || isOffline}
            onClick={handleMarkCompleted}
            className="py-3.5 px-4 rounded-2xl bg-white hover:bg-[#FAF7F2] text-[#0F3D2E] font-extrabold text-xs sm:text-sm cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            MARK COMPLETED
          </button>

          <button
            type="button"
            disabled={busy || isOffline}
            onClick={handleMoveNext}
            className="py-3.5 px-4 rounded-2xl bg-[#B8322E] hover:bg-[#9E2824] text-white font-extrabold text-xs sm:text-sm cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <span>MOVE TO NEXT HOUSE</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {nextHouse && (
          <p className="text-xs text-[#CBE0D6] pt-1">
            Next scheduled: <strong className="text-white">{nextHouse.house?.name}</strong> (
            {nextHouse.planned_time})
          </p>
        )}

        {activeEvent && (
          <div className="pt-2 border-t border-white/15 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#D6E7DF]">
              Event Status: <strong className="text-[#F2D18A]">{activeEvent.status}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {activeEvent.status === 'UPCOMING' && (
                <button
                  type="button"
                  disabled={busy || isOffline}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const res = await apiFetch(`/api/events/${activeEvent.id}/start`, {
                        method: 'POST',
                        body: JSON.stringify({})
                      });
                      onSnapshotUpdate?.(res.snapshot);
                      setFeedback('Carol event started!');
                    } catch (err) {
                      setFeedback(err.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-400 text-[#0B2E22] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Start Carols
                </button>
              )}
              {isPaused ? (
                <button
                  type="button"
                  disabled={busy || isOffline}
                  onClick={handleResumeEvent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-400 text-[#0B2E22] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Resume Carols
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || isOffline || activeEvent.status === 'CANCELLED'}
                  onClick={() => setPauseModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  Pause Event
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quick Secondary Controls */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveSubView('schedule')}
          className={`p-3.5 rounded-2xl border text-left cursor-pointer ${
            activeSubView === 'schedule'
              ? 'bg-[#0F3D2E] text-white border-[#0F3D2E]'
              : 'bg-white border-[#E6DFD3] text-[#18211D]'
          }`}
        >
          <Calendar className="w-4 h-4 mb-1.5" />
          <p className="text-xs font-extrabold uppercase">VIEW SCHEDULE</p>
        </button>

        <button
          type="button"
          onClick={() => setAnnounceOpen(true)}
          className="p-3.5 rounded-2xl border bg-white border-[#E6DFD3] hover:bg-[#FBF3DF] text-[#18211D] text-left cursor-pointer"
        >
          <Bell className="w-4 h-4 mb-1.5 text-[#C9962D]" />
          <p className="text-xs font-extrabold uppercase">POST ANNOUNCEMENT</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubView('pickups')}
          className={`p-3.5 rounded-2xl border text-left cursor-pointer ${
            activeSubView === 'pickups'
              ? 'bg-[#B8322E] text-white border-[#B8322E]'
              : 'bg-white border-[#E6DFD3] text-[#18211D]'
          }`}
        >
          <Car className="w-4 h-4 mb-1.5" />
          <p className="text-xs font-extrabold uppercase">
            VIEW REQUESTS ({pendingPickups.length})
          </p>
        </button>
      </div>

      {activeSubView === 'schedule' && (
        <div className="space-y-4">
          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#18211D]">
              Exception Management (Skip / Reschedule)
            </h3>
            {(snapshot?.todaySchedules || [])
              .filter((s) => ['Current', 'Scheduled', 'Rescheduled'].includes(s.status))
              .map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-sm text-[#18211D]">{s.house?.name}</p>
                    <p className="text-xs text-[#4E5D56]">
                      #{s.sequence} &bull; {s.planned_time} &bull; {s.status}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSkipTarget(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DFD3] bg-white text-xs font-bold text-[#B8322E] cursor-pointer"
                    >
                      <SkipForward className="w-3.5 h-3.5" /> Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRescheduleTarget(s);
                        setRescheduleDate(s.date);
                        setRescheduleTime(s.planned_time);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DFD3] bg-white text-xs font-bold text-[#0F3D2E] cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" /> Reschedule
                    </button>
                  </div>
                </div>
              ))}
          </div>
          <div className="card-warm p-5">
            <ScheduleBoard snapshot={snapshot} onViewOnMap={onViewLocation} />
          </div>
        </div>
      )}

      {activeSubView === 'pickups' && (
        <div className="card-warm p-5 space-y-3">
          <h3 className="font-display text-lg font-bold">Pickup Requests</h3>
          <PickupRequestsPanel
            requests={snapshot?.pickupRequests || []}
            user={user}
            onViewLocation={onViewLocation}
            onStatusUpdated={onSnapshotUpdate}
          />
        </div>
      )}

      {/* Update Current House Modal (Screen 15) */}
      <Modal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        title="Update Current House"
        subtitle="Select a scheduled house or add a new house on the spot"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveCurrentHouse} className="space-y-4">
          <div className="inline-flex p-1 rounded-xl bg-[#F2ECE2] border border-[#E6DFD3]">
            <button
              type="button"
              onClick={() => setMode('existing')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                mode === 'existing' ? 'bg-[#0F3D2E] text-white' : 'text-[#4E5D56]'
              }`}
            >
              Select Scheduled House
            </button>
            <button
              type="button"
              onClick={() => setMode('new')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                mode === 'new' ? 'bg-[#0F3D2E] text-white' : 'text-[#4E5D56]'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              Add New House
            </button>
          </div>

          {mode === 'existing' ? (
            <div>
              <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
                Choose House
              </label>
              <select
                value={selectedHouseId}
                onChange={(e) => handleSelectExistingHouse(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm font-semibold"
              >
                {(snapshot?.houses || []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} — {h.address}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
                  House / Family Name *
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Mathew Family"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
                  Address / Landmark
                </label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="Street, colony, landmark"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                />
              </div>
            </div>
          )}

          {/* Status Selector */}
          <div>
            <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1.5">
              Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStatus(opt)}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                    status === opt
                      ? 'bg-[#0F3D2E] text-white border-[#0F3D2E]'
                      : 'bg-[#FAF7F2] text-[#18211D] border-[#E6DFD3]'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* GPS + Tap-on-Map Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-[#4E5D56] flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#B8322E]" />
                Pin Location ({Number(lat).toFixed(4)}, {Number(lng).toFixed(4)})
              </span>
              <button
                type="button"
                onClick={grabCurrentGps}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E4EFEA] text-[#0F3D2E] text-xs font-bold cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Use Current GPS
              </button>
            </div>
            {gpsMsg && <p className="text-xs text-[#0F3D2E] font-medium">{gpsMsg}</p>}
            <InteractiveLeafletMap
              currentLocation={cur}
              pickMode
              pickedCoords={{ lat, lng }}
              onPickLocation={(pLat, pLng) => {
                setLat(pLat);
                setLng(pLng);
              }}
              showControls={false}
              heightClass="h-48"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
              Quick Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Singing at the gate, come straight in!"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3.5 rounded-xl bg-[#0F3D2E] hover:bg-[#175742] text-white font-extrabold text-sm cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Broadcasting...' : 'Save & Broadcast Live Location'}
          </button>
        </form>
      </Modal>

      {/* Post Announcement Modal */}
      <Modal
        open={announceOpen}
        onClose={() => setAnnounceOpen(false)}
        title="Post Official Announcement"
        subtitle="Displayed prominently to everyone joining the carols"
      >
        <form onSubmit={handlePublishAnnouncement} className="space-y-4">
          <textarea
            rows={3}
            value={annMsg}
            onChange={(e) => setAnnMsg(e.target.value)}
            placeholder="e.g. Today's carols will pause for 15 minutes at Mary Family."
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
            required
          />
          <label className="flex items-center gap-2 text-xs font-semibold text-[#18211D] cursor-pointer">
            <input
              type="checkbox"
              checked={annPinned}
              onChange={(e) => setAnnPinned(e.target.checked)}
              className="accent-[#C9962D]"
            />
            Pin to top of Home Page
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] text-white font-bold text-sm cursor-pointer"
          >
            Publish Announcement
          </button>
        </form>
      </Modal>

      <ConfirmModal
        open={pauseModalOpen}
        onClose={() => setPauseModalOpen(false)}
        onConfirm={handlePauseEvent}
        title="Pause Carol Event?"
        description="Public viewers will see that carols are temporarily paused along with your reason."
        confirmLabel="Pause Event"
        requireReason
        reasonLabel="Pause reason (e.g. Dinner break, rain delay)"
        danger={false}
        busy={busy}
      />

      <ConfirmModal
        open={Boolean(skipTarget)}
        onClose={() => setSkipTarget(null)}
        onConfirm={handleSkipHouse}
        title={`Skip ${skipTarget?.house?.name}?`}
        description="This house will be marked as SKIPPED in today's schedule."
        confirmLabel="Confirm Skip"
        requireReason
        reasonLabel="Reason for skipping"
        busy={busy}
      />

      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title={`Reschedule ${rescheduleTarget?.house?.name || 'House'}`}
        subtitle="Move this visit to another date or time"
      >
        <form onSubmit={handleRescheduleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
                New Date
              </label>
              <input
                type="date"
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
                New Planned Time
              </label>
              <input
                type="text"
                value={rescheduleTime}
                onChange={(e) => setRescheduleTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
              Reason
            </label>
            <input
              type="text"
              value={rescheduleReason}
              onChange={(e) => setRescheduleReason(e.target.value)}
              placeholder="e.g. Host family requested tomorrow evening"
              className="w-full px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] text-white font-bold text-sm cursor-pointer"
          >
            Save Reschedule
          </button>
        </form>
      </Modal>
    </div>
  );
}
