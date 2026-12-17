import React, { useState } from 'react';
import { Flag, LocateFixed, MapPin, MessageSquare, Trash2 } from 'lucide-react';
import { Modal, EmptyState, ConfirmModal } from '../ui/Primitives';
import { apiFetch } from '../../lib/api';
import { formatTimeAgo } from '../../lib/maps';

export function CreatePostModal({ open, onClose, user, connectionState = 'connected', onOpenAuth, onSuccess }) {
  const [message, setMessage] = useState('');
  const [coords, setCoords] = useState(null);
  const [isPickup, setIsPickup] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const isOffline = connectionState === 'offline';

  function attachLocation() {
    if (!navigator.geolocation) {
      setGpsStatus('GPS is unavailable on this browser.');
      return;
    }
    setGpsStatus('Getting your current coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        setCoords({ lat, lng });
        setGpsStatus(`GPS attached (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
      },
      () => setGpsStatus('Permission denied. You can post without coordinates.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          message,
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          is_pickup_tag: isPickup
        })
      });
      setMessage('');
      setCoords(null);
      setGpsStatus('');
      setIsPickup(false);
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
      title="Post to Community Feed"
      subtitle="Visible to everyone participating in the carols (no private chat)"
    >
      {!user ? (
        <div className="space-y-4 text-center py-2">
          <p className="text-sm text-[#4E5D56]">
            Sign in or register with your name and mobile number to post an update to the group.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth?.('register');
            }}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] text-white font-bold text-sm cursor-pointer"
          >
            Quick Register / Sign In
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1.5">
              Public Message
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. We are 4 people joining from Kukatpally in 15 minutes!"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={attachLocation}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] hover:bg-[#E4EFEA] text-xs font-semibold text-[#0F3D2E] cursor-pointer"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {coords ? 'Update Location' : 'Attach Current Location'}
            </button>

            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-xs font-semibold text-[#18211D] cursor-pointer">
              <input
                type="checkbox"
                checked={isPickup}
                onChange={(e) => setIsPickup(e.target.checked)}
                className="accent-[#B8322E]"
              />
              Mark as Pickup Note
            </label>
          </div>
          {gpsStatus && <p className="text-xs text-[#4E5D56]">{gpsStatus}</p>}

          {error && <p className="text-xs text-[#B8322E] font-semibold">{error}</p>}
          {isOffline && (
            <p className="text-xs text-amber-800 font-semibold">
              You are offline. Reconnect to publish a post.
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || isOffline}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] hover:bg-[#175742] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Posting...' : 'Publish Public Post'}
          </button>
        </form>
      )}
    </Modal>
  );
}

export function GlobalFeedList({ posts = [], user, onViewLocation, onPostDeleted, limit = null }) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [reportTargetId, setReportTargetId] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const items = limit ? posts.slice(0, limit) : posts;
  const isModerator = user && (user.role === 'coordinator' || user.role === 'admin');

  async function confirmDelete() {
    if (!confirmDeleteId) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/posts/${confirmDeleteId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onPostDeleted?.(res.snapshot);
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReport({ reason }) {
    if (!reportTargetId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/posts/${reportTargetId}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      setReportTargetId(null);
      setNotice('Thank you. Post reported for coordinator/admin review.');
    } catch (err) {
      setNotice(err.message);
      setReportTargetId(null);
    } finally {
      setBusy(false);
    }
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={MessageSquare}
        title="No community posts yet"
        description="Share when you're joining or coordinate rides publicly here."
      />
    );
  }

  return (
    <div className="space-y-3">
      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#E4EFEA] border border-[#C1DDD0] text-xs font-semibold text-[#0F3D2E]">
          {notice}
        </div>
      )}

      {items.map((post) => {
        const canDelete = (user && Number(user.id) === Number(post.user_id)) || isModerator;
        const canReport = user && Number(user.id) !== Number(post.user_id);
        return (
          <div key={post.id} className="p-4 rounded-2xl bg-white border border-[#E6DFD3]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-[#18211D]">{post.userName}</span>
                {post.userRole !== 'user' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#E4EFEA] text-[#0F3D2E]">
                    {post.userRole}
                  </span>
                )}
                {post.is_pickup_tag && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#FBEAE9] text-[#B8322E]">
                    Pickup
                  </span>
                )}
                <span className="text-xs text-[#809188]">{formatTimeAgo(post.created_at)}</span>
              </div>

              <div className="flex items-center gap-1">
                {canReport && (
                  <button
                    type="button"
                    onClick={() => setReportTargetId(post.id)}
                    className="p-1.5 rounded-lg text-[#809188] hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                    title="Report post"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(post.id)}
                    className="p-1.5 rounded-lg text-[#809188] hover:text-[#B8322E] hover:bg-[#FBEAE9] cursor-pointer"
                    title="Delete post"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <p className="text-sm text-[#18211D] mt-1.5 leading-relaxed">{post.message}</p>

            {post.has_location && typeof post.latitude === 'number' && (
              <button
                type="button"
                onClick={() =>
                  onViewLocation?.({
                    lat: post.latitude,
                    lng: post.longitude,
                    label: `Post by ${post.userName}`
                  })
                }
                className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF7F2] border border-[#E6DFD3] text-xs font-semibold text-[#0F3D2E] hover:bg-[#E4EFEA] cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                View Shared Location
              </button>
            )}
          </div>
        );
      })}

      <ConfirmModal
        open={Boolean(confirmDeleteId)}
        onClose={() => setConfirmDeleteId(null)}
        onConfirm={confirmDelete}
        title="Delete Community Post?"
        description="This post will be removed from the public community feed."
        confirmLabel="Delete Post"
        busy={busy}
      />

      <ConfirmModal
        open={Boolean(reportTargetId)}
        onClose={() => setReportTargetId(null)}
        onConfirm={confirmReport}
        title="Report Community Post"
        description="Flag this message for review by the church coordinators and Super Admin."
        confirmLabel="Submit Report"
        requireReason
        reasonLabel="Why are you reporting this post?"
        danger={false}
        busy={busy}
      />
    </div>
  );
}
