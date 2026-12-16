import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  History,
  Home,
  LogOut,
  Search,
  Shield,
  Trash2,
  UserCheck,
  Users
} from 'lucide-react';
import { SectionHeader, StatusBadge } from '../components/ui/Primitives';
import { GlobalFeedList } from '../components/community/CreatePostModal';
import { PickupRequestsPanel } from '../components/community/PickupRequestModal';
import { apiFetch } from '../lib/api';
import { formatClock, formatDisplayDate } from '../lib/maps';

const SCHEDULE_STATUSES = ['Scheduled', 'Current', 'Completed', 'Skipped', 'Rescheduled'];

export function AdminDashboardPage({
  snapshot,
  user,
  onSnapshotUpdate,
  onViewLocation,
  onNavigate,
  onLogout
}) {
  const [tab, setTab] = useState('users'); // users | houses | schedule | moderation | logs
  const [usersData, setUsersData] = useState({ users: [], activeCoordinatorCount: 0, maxCoordinators: 5 });
  const [searchQ, setSearchQ] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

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

  async function changeUserRole(u, nextRole) {
    setErr('');
    let passcode;
    if (nextRole === 'coordinator') {
      passcode = window.prompt(`Assign a coordinator passcode for ${u.name}:`, 'carol5');
      if (!passcode) return;
    }
    try {
      await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole, passcode })
      });
      await loadUsers();
      const fresh = await apiFetch('/api/carols/state');
      onSnapshotUpdate?.(fresh);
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
          house_id: schHouseId,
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
      body: JSON.stringify({ orderedIds: reordered.map((s) => s.id) })
    });
    onSnapshotUpdate?.(res.snapshot);
  }

  async function deleteSchedule(id) {
    const res = await apiFetch(`/api/admin/schedules/${id}`, { method: 'DELETE' });
    onSnapshotUpdate?.(res.snapshot);
  }

  const coordinators = usersData.users.filter((u) => u.role === 'coordinator');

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
            {usersData.activeCoordinatorCount} / {usersData.maxCoordinators}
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
            {(snapshot?.pickupRequests || []).filter((p) => p.status === 'pending').length}
          </p>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-[#F2ECE2] border border-[#E6DFD3]">
        {[
          { id: 'users', label: 'Users & 5 Coordinators', icon: Users },
          { id: 'houses', label: 'Manage Houses', icon: Home },
          { id: 'schedule', label: 'Manage Schedule', icon: UserCheck },
          { id: 'moderation', label: 'Moderation', icon: Shield },
          { id: 'logs', label: 'Activity Logs', icon: History }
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
                  Authorized Coordinators ({usersData.activeCoordinatorCount} / 5)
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
                    onClick={() => handleDeleteHouse(h.id)}
                    className="p-1.5 rounded-lg text-[#B8322E] hover:bg-[#FBEAE9] cursor-pointer"
                    title="Delete house"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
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
                      value={item.status}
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
                      onClick={() => deleteSchedule(item.id)}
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

      {/* TAB: MODERATION */}
      {tab === 'moderation' && (
        <div className="space-y-4">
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
          </div>
        </div>
      )}

      {/* TAB: ACTIVITY LOGS */}
      {tab === 'logs' && (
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
                    {log.house_name} &mdash; <span className="font-normal">{log.action}</span>
                  </p>
                  <p className="text-xs text-[#4E5D56]">
                    By {log.coordinator_name} &bull; {log.location_label}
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
      )}
    </div>
  );
}
