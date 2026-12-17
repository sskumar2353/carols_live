import React, { useState } from 'react';
import { Calendar, CheckCircle2, ChevronDown, ChevronUp, Clock, MapPin, Navigation } from 'lucide-react';
import { StatusBadge, EmptyState } from '../ui/Primitives';
import { buildGoogleMapsDirUrl, formatClock, formatDisplayDate } from '../../lib/maps';

export function CompletedHousesList({ todaySchedules = [], onViewOnMap, limit = null }) {
  const completed = todaySchedules.filter((s) => s.status === 'Completed');
  const items = limit ? completed.slice(0, limit) : completed;

  if (items.length === 0) {
    return (
      <EmptyState
        icon={CheckCircle2}
        title="No houses completed yet today"
        description="As the carol group finishes each house, completed homes appear here."
      />
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#E6DFD3]"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-7 h-7 rounded-full bg-[#E4EFEA] text-[#0F3D2E] grid place-items-center shrink-0 mt-0.5 font-bold text-xs">
              ✓
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm text-[#18211D] truncate">{item.house?.name}</p>
              <p className="text-xs text-[#4E5D56] truncate">{item.house?.address}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-semibold text-[#0F3D2E]">
              {item.completed_at ? formatClock(item.completed_at) : item.planned_time}
            </span>
            {onViewOnMap && item.house?.latitude && (
              <button
                type="button"
                onClick={() =>
                  onViewOnMap({
                    lat: item.house.latitude,
                    lng: item.house.longitude,
                    label: item.house.name
                  })
                }
                className="p-1.5 rounded-lg border border-[#E6DFD3] bg-white hover:bg-[#E4EFEA] text-[#0F3D2E] cursor-pointer"
                title="View on Map"
              >
                <MapPin className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function UpcomingHousesList({ todaySchedules = [], onViewOnMap, limit = null }) {
  const upcoming = todaySchedules.filter((s) => s.status === 'Scheduled');
  const items = limit ? upcoming.slice(0, limit) : upcoming;

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Clock}
        title="No more scheduled houses today"
        description="Check Tomorrow's Carols to see the next evening's route."
      />
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((item, idx) => {
        const isNext = idx === 0;
        const navUrl = buildGoogleMapsDirUrl(
          item.house?.latitude,
          item.house?.longitude,
          item.house?.address
        );
        return (
          <div
            key={item.id}
            className={`p-3.5 rounded-2xl border ${
              isNext
                ? 'bg-[#FBF3DF] border-[#C9962D]/50 shadow-sm'
                : 'bg-white border-[#E6DFD3]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                      isNext ? 'bg-[#C9962D] text-white' : 'bg-[#F2ECE2] text-[#4E5D56]'
                    }`}
                  >
                    {isNext ? 'NEXT' : `Then #${item.sequence}`}
                  </span>
                  <span className="text-xs font-bold text-[#18211D]">{item.planned_time}</span>
                </div>
                <p className="font-bold text-sm text-[#18211D] mt-1">{item.house?.name}</p>
                <p className="text-xs text-[#4E5D56] mt-0.5">{item.house?.address}</p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onViewOnMap && item.house?.latitude && (
                  <button
                    type="button"
                    onClick={() =>
                      onViewOnMap({
                        lat: item.house.latitude,
                        lng: item.house.longitude,
                        label: `Upcoming: ${item.house.name}`
                      })
                    }
                    className="p-2 rounded-xl border border-[#E6DFD3] bg-white hover:bg-[#FAF7F2] text-[#0F3D2E] cursor-pointer"
                    title="View on Map"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                  </button>
                )}
                {navUrl && (
                  <a
                    href={navUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl bg-[#0F3D2E] text-white hover:bg-[#175742]"
                    title="Navigate"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TomorrowScheduleCard({ tomorrowDate, tomorrowSchedules = [], onViewOnMap }) {
  const [expandedId, setExpandedId] = useState(null);

  return (
    <div className="card-warm p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#C9962D]">
            Tomorrow&apos;s Carols
          </p>
          <h3 className="font-display text-lg font-bold text-[#18211D]">
            {formatDisplayDate(tomorrowDate)}
          </h3>
        </div>
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#F2ECE2] text-[#18211D]">
          {tomorrowSchedules.length} {tomorrowSchedules.length === 1 ? 'house' : 'houses'}
        </span>
      </div>

      {tomorrowSchedules.length === 0 ? (
        <p className="text-xs text-[#4E5D56]">Tomorrow&apos;s houses have not been published yet.</p>
      ) : (
        <div className="space-y-2">
          {tomorrowSchedules.map((item) => {
            const isOpen = expandedId === item.id;
            const navUrl = buildGoogleMapsDirUrl(
              item.house?.latitude,
              item.house?.longitude,
              item.house?.address
            );
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[#E6DFD3] bg-[#FAF7F2]/75 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : item.id)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[#18211D] truncate">{item.house?.name}</p>
                    <p className="text-xs text-[#4E5D56]">{item.planned_time}</p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#4E5D56] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#4E5D56] shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-[#E6DFD3]/70 space-y-2 text-xs text-[#4E5D56]">
                    <p>{item.house?.address}</p>
                    {item.house?.hostName && <p>Host: {item.house.hostName}</p>}
                    <div className="flex items-center gap-2 pt-1">
                      {onViewOnMap && item.house?.latitude && (
                        <button
                          type="button"
                          onClick={() =>
                            onViewOnMap({
                              lat: item.house.latitude,
                              lng: item.house.longitude,
                              label: `Tomorrow: ${item.house.name}`
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E6DFD3] font-semibold text-[#0F3D2E] cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" /> View Map
                        </button>
                      )}
                      {navUrl && (
                        <a
                          href={navUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F3D2E] font-semibold text-white"
                        >
                          <Navigation className="w-3.5 h-3.5" /> Directions
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ScheduleBoard({ snapshot, onViewOnMap }) {
  const [tab, setTab] = useState('today');
  const todayList = snapshot?.todaySchedules || [];
  const tomorrowList = snapshot?.tomorrowSchedules || [];
  const futureList = snapshot?.futureSchedules || [];

  const completed = todayList.filter((s) => s.status === 'Completed');
  const current = todayList.filter((s) => s.status === 'Current');
  const upNext = todayList.filter((s) => s.status === 'Scheduled');
  const otherToday = todayList.filter(
    (s) => !['Completed', 'Current', 'Scheduled'].includes(s.status)
  );

  return (
    <div className="space-y-4">
      <div className="inline-flex p-1 rounded-2xl bg-[#F2ECE2] border border-[#E6DFD3]">
        {[
          { id: 'today', label: `Today (${todayList.length})` },
          { id: 'tomorrow', label: `Tomorrow (${tomorrowList.length})` },
          { id: 'future', label: `Upcoming Days (${futureList.length})` }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
              tab === t.id ? 'bg-[#0F3D2E] text-white shadow-sm' : 'text-[#4E5D56] hover:text-[#18211D]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'today' && (
        <div className="space-y-5">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#B8322E] mb-2">
              Currently Visiting
            </h4>
            {current.length === 0 ? (
              <p className="text-xs text-[#4E5D56]">No house marked as Currently Visiting right now.</p>
            ) : (
              current.map((s) => (
                <div
                  key={s.id}
                  className="p-4 rounded-2xl bg-[#FBEAE9] border border-[#F2C7C5] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status="Current" pulse />
                      <span className="text-xs font-bold text-[#4E5D56]">{s.planned_time}</span>
                    </div>
                    <p className="font-display text-lg font-bold text-[#18211D] mt-1">
                      {s.house?.name}
                    </p>
                    <p className="text-xs text-[#4E5D56]">{s.house?.address}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onViewOnMap?.({
                        lat: s.house.latitude,
                        lng: s.house.longitude,
                        label: s.house.name
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Map
                  </button>
                </div>
              ))
            )}
          </div>

          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#C9962D] mb-2">
              Up Next ({upNext.length})
            </h4>
            <UpcomingHousesList todaySchedules={todayList} onViewOnMap={onViewOnMap} />
          </div>

          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0F3D2E] mb-2">
              Completed ({completed.length})
            </h4>
            <CompletedHousesList todaySchedules={todayList} onViewOnMap={onViewOnMap} />
          </div>

          {otherToday.length > 0 && (
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#4E5D56] mb-2">
                Skipped / Rescheduled
              </h4>
              <div className="space-y-2">
                {otherToday.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl bg-white border border-[#E6DFD3] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-sm text-[#18211D]">{s.house?.name}</p>
                      <p className="text-xs text-[#4E5D56]">{s.planned_time}</p>
                      {(s.skip_reason || s.reschedule_reason) && (
                        <p className="text-xs text-[#9A6F14] mt-0.5">
                          Reason: {s.skip_reason || s.reschedule_reason}
                        </p>
                      )}
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'tomorrow' && (
        <TomorrowScheduleCard
          tomorrowDate={snapshot?.tomorrow}
          tomorrowSchedules={tomorrowList}
          onViewOnMap={onViewOnMap}
        />
      )}

      {tab === 'future' && (
        <div className="space-y-3">
          {futureList.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="No future days scheduled yet"
              description="Coordinators and Admin can add upcoming days in their dashboards."
            />
          ) : (
            futureList.map((s) => (
              <div
                key={s.id}
                className="p-4 rounded-2xl bg-white border border-[#E6DFD3] flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-xs font-bold text-[#C9962D]">{formatDisplayDate(s.date)}</p>
                  <p className="font-bold text-sm text-[#18211D] mt-0.5">{s.house?.name}</p>
                  <p className="text-xs text-[#4E5D56]">
                    {s.planned_time} &bull; {s.house?.address}
                  </p>
                </div>
                <StatusBadge status={s.status} />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
