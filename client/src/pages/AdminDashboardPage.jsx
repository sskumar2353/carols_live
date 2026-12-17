import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  EyeOff,
  History,
  Home,
  LogOut,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  Users
} from 'lucide-react';
import { ConfirmModal, Modal, SectionHeader, StatusBadge } from '../components/ui/Primitives';
import { GlobalFeedList } from '../components/community/CreatePostModal';
import { PickupRequestsPanel } from '../components/community/PickupRequestModal';
import { apiFetch } from '../lib/api';
import { formatClock, formatDisplayDate } from '../lib/maps';

const SCHEDULE_STATUSES = ['SCHEDULED', 'CURRENT', 'COMPLETED', 'SKIPPED', 'RESCHEDULED'];

export function AdminDashboardPage({
  snapshot,
  user,
  connectionState = 'connected',
  onSnapshotUpdate,
  onViewLocation,
  onNavigate,
  onLogout
}) {
  const isOffline = connectionState === 'offline';
  const [tab, setTab] = useState('users'); // users | houses | schedule | events | moderation | logs
  const [usersData, setUsersData] = useState({ users: [], coordinatorCount: 0, maxCoordinators: 5 });
  const [searchQ, setSearchQ] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirmState, setConfirmState] = useState(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [promoteModal, setPromoteModal] = useState(null);
  const [promotePasscode, setPromotePasscode] = useState('');

  // Add Event form
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState(snapshot?.today || '');
  const [eventStart, setEventStart] = useState('18:30');
  const [eventArea, setEventArea] = useState(snapshot?.settings?.area || '');

  // Add Coordinator form
  const [coordName, setCoordName] = useState('');
  const [coordMobile, setCoordMobile] = useState('');
  const [coordPasscode, setCoordPasscode] = useState('');

  // Add House form
  const [houseName, setHouseName] = useState('');
  const [hostName, setHostName] = useState('');
  const [houseAddr, setHouseAddr] = useState('');
  const [houseContact, setHouseContact] = useState('');
  const [houseMapsUrl, setHouseMapsUrl] = useState('');
  const [houseLat, setHouseLat] = useState('17.4892');
  const [houseLng, setHouseLng] = useState('78.3929');

  // Add Schedule form
  const [schHouseId, setSchHouseId] = useState('');
  const [schDate, setSchDate] = useState(snapshot?.today || '');
  const [schTime, setSchTime] = useState('7:30 PM');

  async function loadUsers(query = searchQ) {
    try {
      const res = await apiFetch(`/api/admin/users?q=${encodeURIComponent(query)}`);
      setUsersData(res);
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    if (user?.role === 'admin') {
      loadUsers('');
    }
  }, [user?.role]);

  useEffect(() => {
    if (!schHouseId && snapshot?.houses?.length) {
      setSchHouseId(snapshot.houses[0].id);
    }
    if (!schDate && snapshot?.today) {
      setSchDate(snapshot.today);
    }
  }, [snapshot]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="card-warm p-6 text-center space-y-3">
        <Shield className="w-8 h-8 text-[#B8322E] mx-auto" />
        <h2 className="font-display text-xl font-bold">Super Admin Access Only</h2>
        <p className="text-sm text-[#4E5D56]">
          Please sign in with the Super Admin account to manage users, the 5 coordinators, houses, and schedules.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="px-4 py-2.5 rounded-xl bg-[#18211D] text-white text-xs font-bold cursor-pointer"
        >
          Go to Sign In
        </button>
      </div>
    );
  }

  async function handleAddCoordinator(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/admin/coordinators', {
        method: 'POST',
        body: JSON.stringify({
          name: coordName,
          mobile: coordMobile,
          passcode: coordPasscode
        })
      });
      setCoordName('');
      setCoordMobile('');
      setCoordPasscode('');
      setMsg('Authorized coordinator saved.');
      await loadUsers();
      const fresh = await apiFetch('/api/carols/state');
      onSnapshotUpdate?.(fresh);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function toggleUserActive(u) {
    setErr('');
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active })
      });
      await loadUsers();
    } catch (e) {
      setErr(e.message);
    }
  }

  async function changeUserRole(u, nextRole, explicitPasscode = undefined) {
    setErr('');
    if (nextRole === 'coordinator' && explicitPasscode === undefined) {
      setPromotePasscode('');
      setPromoteModal(u);
      return;
    }
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole, passcode: explicitPasscode })
      });
      setPromoteModal(null);
      setPromotePasscode('');
      await loadUsers();
      const fresh = await apiFetch('/api/carols/state');
      onSnapshotUpdate?.(fresh);
    } catch (e) {
      setErr(e.message);
    }
  }

  async function handleRestoreHouse(id) {
    setErr('');
    try {
      const res = await apiFetch(`/api/admin/houses/${id}/restore`, { method: 'POST', body: JSON.stringify({}) });
      setMsg('House restored to active directory.');
      onSnapshotUpdate?.(res.snapshot);
    } catch (e) {
      setErr(e.message);
    }
  }

  async function handleAddHouse(e) {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch('/api/admin/houses', {
        method: 'POST',
        body: JSON.stringify({
          name: houseName,
          hostName,
          address: houseAddr,
          contact: houseContact,
          mapsUrl: houseMapsUrl,
          latitude: Number(houseLat),
          longitude: Number(houseLng)
        })
      });
      setHouseName('');
      setHostName('');
      setHouseAddr('');
      setHouseContact('');
      setHouseMapsUrl('');
      setMsg('House added.');
      onSnapshotUpdate?.(res.snapshot);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function handleDeleteHouse(id) {
    setErr('');
    try {
      const res = await apiFetch(`/api/admin/houses/${id}`, { method: 'DELETE' });
      setMsg('House archived cleanly.');
      onSnapshotUpdate?.(res.snapshot);
    } catch (e) {
      setErr(e.message);
    }
  }

  async function handleAddSchedule(e) {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch('/api/admin/schedules', {
        method: 'POST',
        body: JSON.stringify({
          house_id: Number(schHouseId),
          date: schDate,
          planned_time: schTime
        })
      });
      setMsg('Schedule entry added.');
      onSnapshotUpdate?.(res.snapshot);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function updateScheduleStatus(item, nextStatus) {
    const res = await apiFetch(`/api/admin/schedules/${item.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: nextStatus })
    });
    onSnapshotUpdate?.(res.snapshot);
  }

  async function moveScheduleOrder(dayList, index, direction) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= dayList.length) return;
    const reordered = [...dayList];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const res = await apiFetch('/api/admin/schedules/reorder', {
      method: 'POST',
      body: JSON.stringify({
        date: dayList[0]?.date,
        orderedIds: reordered.map((s) => Number(s.id))
      })
    });
    onSnapshotUpdate?.(res.snapshot);
  }

  async function deleteSchedule(id) {
    const res = await apiFetch(`/api/admin/schedules/${id}`, { method: 'DELETE' });
    setMsg('Schedule entry deleted.');
    onSnapshotUpdate?.(res.snapshot);
  }

  async function handleCreateEvent(e) {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          name: eventName,
          event_date: eventDate,
          start_time: eventStart,
          area_label: eventArea
        })
      });
      setEventName('');
      setMsg('Carol event created.');
      onSnapshotUpdate?.(res.snapshot);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function handleModeratePost(postId, nextStatus, note = 'Moderated by admin') {
    setErr('');
    try {
      const res = await apiFetch(`/api/admin/posts/${postId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, moderation_note: note })
      });
      setMsg(`Post updated to ${nextStatus}.`);
      onSnapshotUpdate?.(res.snapshot);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function handleDismissReport(reportId) {
    setErr('');
    try {
      const res = await apiFetch(`/api/admin/reports/${reportId}/dismiss`, { method: 'PATCH' });
      onSnapshotUpdate?.(res.snapshot);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function runConfirmedAction(extra) {
    if (!confirmState) return;
    setBusyConfirm(true);
    setErr('');
    try {
      await confirmState.action(extra);
      setConfirmState(null);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyConfirm(false);
    }
  }

  const coordinators = usersData.users.filter((u) => u.role === 'coordinator');
  const coordCount = usersData.coordinatorCount ?? usersData.activeCoordinatorCount ?? 0;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Super Admin Console"
        subtitle="Manage users, the 5 authorized coordinators, houses, schedules, moderation & activity logs"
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

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card-warm p-4">
          <p className="text-[11px] font-bold uppercase text-[#4E5D56]">Coordinators</p>
          <p className="font-display text-2xl font-bold text-[#0F3D2E] mt-1">
            {coordCount} / {usersData.maxCoordinators || 5}
          </p>
        </div>
        <div className="card-warm p-4">
          <p className="text-[11px] font-bold uppercase text-[#4E5D56]">Total Users</p>
          <p className="font-display text-2xl font-bold text-[#18211D] mt-1">
            {usersData.users.length}
          </p>
        </div>
        <div className="card-warm p-4">
          <p className="text-[11px] font-bold uppercase text-[#4E5D56]">Houses</p>
          <p className="font-display text-2xl font-bold text-[#18211D] mt-1">
            {snapshot?.houses?.length || 0}
          </p>
        </div>
        <div className="card-warm p-4">
          <p className="text-[11px] font-bold uppercase text-[#4E5D56]">Pending Pickups</p>
          <p className="font-display text-2xl font-bold text-[#B8322E] mt-1">
            {
              (snapshot?.pickupRequests || []).filter((p) =>
                ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'pending'].includes(p.status)
              ).length
            }
          </p>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-[#F2ECE2] border border-[#E6DFD3]">
        {[
          { id: 'users', label: 'Users & 5 Coordinators', icon: Users },
          { id: 'houses', label: 'Manage Houses', icon: Home },
          { id: 'schedule', label: 'Manage Schedule', icon: UserCheck },
          { id: 'events', label: 'Events & Reset', icon: Calendar },
          { id: 'moderation', label: 'Moderation', icon: Shield },
          { id: 'logs', label: 'Activity & Audit', icon: History }
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setErr('');
                setMsg('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                tab === t.id ? 'bg-[#18211D] text-white' : 'text-[#4E5D56] hover:text-[#18211D]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-[#E4EFEA] border border-[#C1DDD0] text-xs font-bold text-[#0F3D2E]">
          {msg}
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-xl bg-[#FBEAE9] border border-[#F2C7C5] text-xs font-bold text-[#B8322E]">
          {err}
        </div>
      )}

      {/* TAB: USERS & 5 COORDINATORS */}
      {tab === 'users' && (
        <div className="space-y-5">
          <div className="card-warm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">
                  Authorized Coordinators ({coordCount} / 5)
                </h3>
                <p className="text-xs text-[#4E5D56]">
                  Strictly capped at 5 authorized coordinators who can update live house locations.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {coordinators.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-sm text-[#18211D]">{c.name}</p>
                    <p className="text-xs font-mono-tech text-[#4E5D56]">
                      {c.mobile} &bull; {c.active ? 'Active Coordinator' : 'Deactivated'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => changeUserRole(c, 'user')}
                      className="px-2.5 py-1 rounded-lg border border-[#E6DFD3] bg-white text-xs font-semibold cursor-pointer"
                    >
                      Demote to User
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleUserActive(c)}
                      className="px-2.5 py-1 rounded-lg bg-[#0F3D2E] text-white text-xs font-semibold cursor-pointer"
                    >
                      {c.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddCoordinator} className="pt-3 border-t border-[#E6DFD3] grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                placeholder="Coordinator Name"
                value={coordName}
                onChange={(e) => setCoordName(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                required
              />
              <input
                type="tel"
                placeholder="Mobile Number"
                value={coordMobile}
                onChange={(e) => setCoordMobile(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                required
              />
              <input
                type="text"
                placeholder="Passcode (4+ chars)"
                value={coordPasscode}
                onChange={(e) => setCoordPasscode(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                required
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
              >
                + Assign Coordinator
              </button>
            </form>
          </div>

          <div className="card-warm p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold">All Registered Users</h3>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#809188] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => {
                    setSearchQ(e.target.value);
                    loadUsers(e.target.value);
                  }}
                  placeholder="Search name or mobile..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              {usersData.users.map((u) => (
                <div
                  key={u.id}
                  className="p-3 rounded-xl bg-white border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-sm text-[#18211D]">{u.name}</p>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#F2ECE2] text-[#18211D]">
                        {u.role}
                      </span>
                      {!u.active && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#FBEAE9] text-[#B8322E]">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#4E5D56] font-mono-tech">
                      {u.mobile} &bull; Registered {new Date(u.created_at).toLocaleDateString()}
                    </p>
                  </div>

                  {u.role !== 'admin' && (
                    <div className="flex items-center gap-2">
                      {u.role === 'user' && (
                        <button
                          type="button"
                          onClick={() => changeUserRole(u, 'coordinator')}
                          className="px-2.5 py-1 rounded-lg border border-[#E6DFD3] text-xs font-semibold hover:bg-[#E4EFEA] cursor-pointer"
                        >
                          Make Coordinator
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleUserActive(u)}
                        className="px-2.5 py-1 rounded-lg bg-[#F2ECE2] text-xs font-semibold text-[#18211D] cursor-pointer"
                      >
                        {u.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: MANAGE HOUSES */}
      {tab === 'houses' && (
        <div className="space-y-4">
          <form onSubmit={handleAddHouse} className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Add Church Member House</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="House Name (e.g. Samuel Family)"
                value={houseName}
                onChange={(e) => setHouseName(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
              <input
                type="text"
                placeholder="Host Name (Optional)"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
            </div>
            <input
              type="text"
              placeholder="Full Street Address"
              value={houseAddr}
              onChange={(e) => setHouseAddr(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="tel"
                placeholder="Host Contact (Admin/Coordinator only)"
                value={houseContact}
                onChange={(e) => setHouseContact(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
              <input
                type="url"
                placeholder="Google Maps Link (Optional)"
                value={houseMapsUrl}
                onChange={(e) => setHouseMapsUrl(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                step="any"
                placeholder="Latitude"
                value={houseLat}
                onChange={(e) => setHouseLat(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
              <input
                type="number"
                step="any"
                placeholder="Longitude"
                value={houseLng}
                onChange={(e) => setHouseLng(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
            >
              + Add House
            </button>
          </form>

          <div className="card-warm p-5 space-y-2.5">
            <h3 className="font-display text-lg font-bold">Houses Directory</h3>
            {(snapshot?.houses || []).map((h) => (
              <div
                key={h.id}
                className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-bold text-sm text-[#18211D]">{h.name}</p>
                  <p className="text-xs text-[#4E5D56] truncate">{h.address}</p>
                  {h.contact && (
                    <p className="text-[11px] font-mono-tech text-[#0F3D2E] mt-0.5">
                      Host Contact (Private): {h.contact}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onViewLocation?.({ lat: h.latitude, lng: h.longitude, label: h.name })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E6DFD3] text-xs font-semibold cursor-pointer"
                  >
                    Map
                  </button>
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() =>
                      setConfirmState({
                        title: `Archive House: ${h.name}?`,
                        description:
                          'Future scheduled stops for this house will be removed while historical logs are preserved.',
                        confirmLabel: 'Archive House',
                        action: () => handleDeleteHouse(h.id)
                      })
                    }
                    className="p-1.5 rounded-lg text-[#B8322E] hover:bg-[#FBEAE9] cursor-pointer disabled:opacity-50"
                    title="Archive house"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {(snapshot?.archivedHouses || []).length > 0 && (
            <div className="card-warm p-5 space-y-2.5">
              <h3 className="font-display text-base font-bold text-[#4E5D56]">
                Archived Houses ({snapshot.archivedHouses.length})
              </h3>
              {snapshot.archivedHouses.map((ah) => (
                <div
                  key={ah.id}
                  className="p-3 rounded-xl bg-[#FAF7F2]/60 border border-[#E6DFD3] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[#18211D] truncate">{ah.name}</p>
                    <p className="text-xs text-[#4E5D56] truncate">{ah.address}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() => handleRestoreHouse(ah.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: MANAGE SCHEDULE */}
      {tab === 'schedule' && (
        <div className="space-y-4">
          <form onSubmit={handleAddSchedule} className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Create Schedule Entry</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={schHouseId}
                onChange={(e) => setSchHouseId(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-semibold"
              >
                {(snapshot?.houses || []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={schDate}
                onChange={(e) => setSchDate(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                required
              />
              <input
                type="text"
                value={schTime}
                onChange={(e) => setSchTime(e.target.value)}
                placeholder="e.g. 8:15 PM"
                className="px-3 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs"
                required
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
            >
              + Add to Schedule
            </button>
          </form>

          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Reorder &amp; Update Status</h3>
            {(snapshot?.schedules || []).map((item, idx) => {
              const sameDayItems = (snapshot?.schedules || []).filter((s) => s.date === item.date);
              const dayIndex = sameDayItems.findIndex((s) => s.id === item.id);
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-white border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-[11px] font-bold text-[#C9962D]">
                      {formatDisplayDate(item.date)} &bull; #{item.sequence} &bull; {item.planned_time}
                    </p>
                    <p className="font-bold text-sm text-[#18211D]">{item.house?.name}</p>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => moveScheduleOrder(sameDayItems, dayIndex, -1)}
                      className="p-1.5 rounded-lg border border-[#E6DFD3] cursor-pointer"
                      title="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveScheduleOrder(sameDayItems, dayIndex, 1)}
                      className="p-1.5 rounded-lg border border-[#E6DFD3] cursor-pointer"
                      title="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>

                    <select
                      value={item.statusCode || item.status?.toUpperCase() || 'SCHEDULED'}
                      onChange={(e) => updateScheduleStatus(item, e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-bold"
                    >
                      {SCHEDULE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Delete Schedule Stop: ${item.house?.name}?`,
                          description: `Remove ${item.house?.name} (${item.planned_time}) from ${item.date}.`,
                          confirmLabel: 'Delete Stop',
                          action: () => deleteSchedule(item.id)
                        })
                      }
                      className="p-1.5 rounded-lg text-[#B8322E] hover:bg-[#FBEAE9] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: EVENTS & LIFECYCLE CONTROLS */}
      {tab === 'events' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateEvent} className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Create Carol Event</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Event Name (e.g. Christmas Carols Day 2)"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
              <input
                type="text"
                placeholder="Area Label"
                value={eventArea}
                onChange={(e) => setEventArea(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              />
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
              <input
                type="time"
                value={eventStart}
                onChange={(e) => setEventStart(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
                required
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
            >
              + Create Carol Event
            </button>
          </form>

          {snapshot?.activeEvent && (
            <div className="card-warm p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase text-[#C9962D]">Active Event Controls</p>
                  <h3 className="font-display text-lg font-bold text-[#18211D]">
                    {snapshot.activeEvent.name}
                  </h3>
                </div>
                <StatusBadge status={snapshot.activeEvent.status} />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {snapshot.activeEvent.status === 'UPCOMING' && (
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={async () => {
                      const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/start`, {
                        method: 'POST',
                        body: JSON.stringify({})
                      });
                      onSnapshotUpdate?.(res.snapshot);
                      setMsg('Event started.');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Start Event
                  </button>
                )}

                {snapshot.activeEvent.status === 'LIVE' && (
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={async () => {
                      const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/complete`, {
                        method: 'POST',
                        body: JSON.stringify({})
                      });
                      onSnapshotUpdate?.(res.snapshot);
                      setMsg('Event marked completed.');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Complete Event
                  </button>
                )}

                {snapshot.activeEvent.status === 'PAUSED' ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/resume`, {
                        method: 'POST',
                        body: JSON.stringify({})
                      });
                      onSnapshotUpdate?.(res.snapshot);
                      setMsg('Event resumed.');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
                  >
                    Resume Event
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: 'Pause Carol Event?',
                        description: 'Displays a temporary pause notice on the public dashboard.',
                        confirmLabel: 'Pause Event',
                        requireReason: true,
                        reasonLabel: 'Pause reason',
                        danger: false,
                        action: async ({ reason }) => {
                          const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/pause`, {
                            method: 'POST',
                            body: JSON.stringify({ reason })
                          });
                          onSnapshotUpdate?.(res.snapshot);
                          setMsg('Event paused.');
                        }
                      })
                    }
                    className="px-3.5 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-bold text-[#18211D] cursor-pointer"
                  >
                    Pause Event
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: 'Cancel Today’s Carol Event?',
                      description: 'Marks the event as CANCELLED on the public live screen.',
                      confirmLabel: 'Cancel Event',
                      requireReason: true,
                      reasonLabel: 'Cancellation reason',
                      action: async ({ reason }) => {
                        const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/cancel`, {
                          method: 'POST',
                          body: JSON.stringify({ reason })
                        });
                        onSnapshotUpdate?.(res.snapshot);
                        setMsg('Event cancelled.');
                      }
                    })
                  }
                  className="px-3.5 py-2 rounded-xl border border-[#F2C7C5] bg-[#FBEAE9] text-xs font-bold text-[#B8322E] cursor-pointer"
                >
                  Cancel Event
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: 'Reset Carol Event Progress?',
                      description:
                        'Resets all stops back to SCHEDULED and clears the active CURRENT location. Audit logs are retained.',
                      confirmLabel: 'Reset Event',
                      confirmPhrase: 'RESET EVENT',
                      action: async ({ confirmPhrase }) => {
                        const res = await apiFetch(`/api/events/${snapshot.activeEvent.id}/reset`, {
                          method: 'POST',
                          body: JSON.stringify({ confirmPhrase })
                        });
                        onSnapshotUpdate?.(res.snapshot);
                        setMsg('Event reset cleanly.');
                      }
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B8322E] text-white text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Event
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: MODERATION */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          {(snapshot?.postReports || []).length > 0 && (
            <div className="card-warm p-5 space-y-3">
              <h3 className="font-display text-lg font-bold text-[#B8322E]">
                Community Post Reports ({snapshot.postReports.filter((r) => r.status === 'OPEN').length} open)
              </h3>
              <div className="space-y-2.5">
                {snapshot.postReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-3.5 rounded-xl bg-[#FFFDF9] border border-[#F2C7C5] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#18211D]">
                        Reported by {rep.reporterName} &bull; Author: {rep.authorName}
                      </span>
                      <StatusBadge status={rep.status} />
                    </div>
                    <p className="text-xs text-[#4E5D56]">Reason: {rep.reason}</p>
                    <p className="text-sm bg-white p-2.5 rounded-lg border border-[#E6DFD3]">
                      “{rep.postMessage}”
                    </p>
                    {rep.status === 'OPEN' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleModeratePost(rep.post_id, 'HIDDEN', rep.reason)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Hide Post
                        </button>
                        <button
                          type="button"
                          onClick={() => handleModeratePost(rep.post_id, 'DELETED', rep.reason)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#B8322E] text-white text-xs font-bold cursor-pointer"
                        >
                          Delete Post
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissReport(rep.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6DFD3] bg-white text-xs font-semibold cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Moderate Pickup Requests</h3>
            <PickupRequestsPanel
              requests={snapshot?.pickupRequests || []}
              user={user}
              onViewLocation={onViewLocation}
              onStatusUpdated={onSnapshotUpdate}
            />
          </div>

          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Moderate Global Posts</h3>
            <GlobalFeedList
              posts={snapshot?.posts || []}
              user={user}
              onViewLocation={onViewLocation}
              onPostDeleted={onSnapshotUpdate}
            />

            {(snapshot?.moderatedPosts || []).length > 0 && (
              <div className="pt-3 border-t border-[#E6DFD3] space-y-2">
                <p className="text-xs font-bold uppercase text-[#4E5D56]">Hidden / Moderated Posts</p>
                {snapshot.moderatedPosts.map((mp) => (
                  <div
                    key={mp.id}
                    className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#18211D]">
                        {mp.userName} &bull; {mp.status}
                      </p>
                      <p className="text-xs text-[#4E5D56]">{mp.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleModeratePost(mp.id, 'ACTIVE', 'Restored by admin')}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0F3D2E] text-white text-xs font-bold cursor-pointer"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: ACTIVITY & AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Coordinator Activity Logs</h3>
            <div className="space-y-2">
              {(snapshot?.activityLogs || []).map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-bold text-[#18211D]">
                      {log.houseName || log.house_name} &mdash;{' '}
                      <span className="font-normal">{log.action}</span>
                    </p>
                    <p className="text-xs text-[#4E5D56]">
                      By {log.coordinatorName || log.coordinator_name} &bull;{' '}
                      {log.locationLabel || log.location_label}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {log.status && <StatusBadge status={log.status} />}
                    <span className="font-mono-tech text-xs text-[#809188]">
                      {formatClock(log.created_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card-warm p-5 space-y-3">
            <h3 className="font-display text-lg font-bold">Security &amp; Compliance Audit Trail</h3>
            <div className="space-y-2">
              {(snapshot?.auditLogs || []).map((al) => (
                <div
                  key={al.id}
                  className="p-3 rounded-xl bg-white border border-[#E6DFD3] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono-tech font-bold text-[#0F3D2E]">{al.action}</span>{' '}
                    <span className="text-[#4E5D56]">
                      ({al.entity_type} #{al.entity_id})
                    </span>
                    <p className="text-[#4E5D56] mt-0.5">Actor: {al.actorName}</p>
                  </div>
                  <span className="font-mono-tech text-[#809188]">{formatClock(al.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        onConfirm={runConfirmedAction}
        title={confirmState?.title}
        description={confirmState?.description}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        confirmPhrase={confirmState?.confirmPhrase || ''}
        requireReason={Boolean(confirmState?.requireReason)}
        reasonLabel={confirmState?.reasonLabel || 'Reason'}
        danger={confirmState?.danger !== false}
        busy={busyConfirm}
      />

      <Modal
        open={Boolean(promoteModal)}
        onClose={() => setPromoteModal(null)}
        title={`Promote ${promoteModal?.name || ''} to Coordinator`}
        subtitle="Set a unique passcode (minimum 6 characters) for this authorized coordinator"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (promoteModal) changeUserRole(promoteModal, 'coordinator', promotePasscode);
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-bold uppercase text-[#4E5D56] mb-1">
              Coordinator Passcode
            </label>
            <input
              type="password"
              minLength={6}
              value={promotePasscode}
              onChange={(e) => setPromotePasscode(e.target.value)}
              placeholder="Enter secure passcode (6+ characters)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm"
              required
            />
          </div>
          <button
            type="submit"
            disabled={isOffline || promotePasscode.trim().length < 6}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            Assign Coordinator Role
          </button>
        </form>
      </Modal>
    </div>
  );
}
