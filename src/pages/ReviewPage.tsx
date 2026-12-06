import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Play, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  buildReviewSchedule,
  EBBINGHAUS_STAGES,
  estimateMemoryRetention,
  formatRelativeReviewTime,
} from '../engine/ebbinghaus';
import { Mascot } from '../components/Mascot';
import type { PracticeLaunchConfig } from './HomePage';

interface ReviewPageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
}

const BUCKET_SHORT_TITLES: Record<string, string> = {
  due: '待复习',
  today: '今天稍后',
  tomorrow: '明天',
  week: '2~7天内',
  later: '8~15天后',
};

export const ReviewPage: React.FC<ReviewPageProps> = ({ onStartPractice }) => {
  const { ebbinghaus, pointsById, removeWrongItem, showToast } = useAppStore();
  const [now, setNow] = useState(() => Date.now());
  const [showMastered, setShowMastered] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const schedule = useMemo(() => buildReviewSchedule(ebbinghaus, now), [ebbinghaus, now]);

  const stageCounts = useMemo(() => {
    const counts = new Array(EBBINGHAUS_STAGES.length).fill(0);
    for (const r of schedule.activeList) {
      counts[Math.min(r.stage, EBBINGHAUS_STAGES.length - 1)] += 1;
    }
    return counts;
  }, [schedule.activeList]);

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4 md:space-y-5">
      <header className="mochi-card p-4 md:p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-extrabold text-[#433226]">遗忘曲线复习</h1>
            <div className="mt-0.5 text-xs font-bold text-[#836C5B] tabular-nums">
              复习中 {schedule.activeList.length} · 已牢记 {schedule.masteredList.length}
            </div>
          </div>
          <Mascot mood={schedule.dueList.length > 0 ? 'study' : 'happy'} size={52} />
        </div>

        <div className="rounded-2xl border border-[#DCEAFE] bg-[#F7FAFF] px-3 py-2.5 space-y-2">
          <svg viewBox="0 0 320 44" className="w-full h-10 overflow-visible" aria-label="艾宾浩斯曲线">
            <path
              d="M 8 8 Q 55 36, 312 40"
              fill="none"
              stroke="#F2667D"
              strokeWidth="1.6"
              strokeDasharray="4 4"
              opacity="0.5"
            />
            <path
              d="M 8 8 Q 24 22, 44 12 Q 68 21, 88 10 Q 112 18, 132 9 Q 156 15, 176 8 Q 200 13, 220 7 Q 244 11, 264 6 Q 288 8, 312 5"
              fill="none"
              stroke="#4F92F5"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {[44, 88, 132, 176, 220, 264, 312].map((cx, i) => (
              <circle
                key={i}
                cx={cx}
                cy={[12, 10, 9, 8, 7, 6, 5][i]}
                r="2.8"
                fill="#FFFFFF"
                stroke="#4F92F5"
                strokeWidth="2"
              />
            ))}
          </svg>

          <div className="grid grid-cols-4 md:grid-cols-8 gap-1.5 md:gap-2">
            {EBBINGHAUS_STAGES.map((st, idx) => (
              <div
                key={st.stage}
                className={`rounded-xl border px-1.5 py-1 text-center tabular-nums ${
                  stageCounts[idx] > 0
                    ? 'border-[#9AC4FA] bg-white text-[#2B4C7E]'
                    : 'border-[#E6EFFC] bg-white/50 text-[#9CB0C9]'
                }`}
              >
                <div className="text-[10px] font-bold">{st.shortLabel}</div>
                <div className="text-xs font-extrabold">{stageCounts[idx]}</div>
              </div>
            ))}
          </div>
        </div>

        {schedule.activeList.length > 0 && (
          <div className="flex gap-2">
            {schedule.dueList.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  onStartPractice({
                    title: '到期复习',
                    pointIds: schedule.dueList.map((x) => x.pointId),
                    isReviewSession: true,
                  })
                }
                className="mochi-btn-primary flex-1 py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4 fill-current" />
                复习到期 ({schedule.dueList.length})
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onStartPractice({
                    title: '错题巩固',
                    pointIds: schedule.activeList.map((x) => x.pointId),
                    isReviewSession: true,
                  })
                }
                className="mochi-btn-primary flex-1 py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4 fill-current" />
                提前巩固 ({schedule.activeList.length})
              </button>
            )}
          </div>
        )}
      </header>

      {schedule.activeList.length === 0 && schedule.masteredList.length === 0 && (
        <div className="mochi-card p-8 text-center space-y-2.5">
          <Mascot mood="celebrate" size={74} className="mx-auto" />
          <div className="text-sm font-extrabold text-[#433226]">暂无错题</div>
        </div>
      )}

      {schedule.buckets.map((bucket) => {
        if (bucket.items.length === 0) return null;
        const isDue = bucket.key === 'due';

        return (
          <section key={bucket.key} className="space-y-2">
            <div className="flex items-center gap-1.5 px-1">
              {isDue ? (
                <AlertCircle className="h-4 w-4 text-[#E54865]" />
              ) : (
                <Clock className="h-4 w-4 text-[#4F92F5]" />
              )}
              <h2 className="text-sm font-extrabold text-[#433226]">
                {BUCKET_SHORT_TITLES[bucket.key]}
              </h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  isDue ? 'bg-[#FFF0F3] text-[#E54865]' : 'bg-[#EEF5FF] text-[#4F92F5]'
                }`}
              >
                {bucket.items.length}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
              {bucket.items.map((rec) => {
                const pt = pointsById.get(rec.pointId);
                if (!pt) return null;
                const retention = estimateMemoryRetention(rec, now);

                return (
                  <div key={rec.pointId} className="mochi-card p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                            isDue
                              ? 'bg-[#FFF0F3] text-[#E54865]'
                              : 'bg-[#EEF5FF] text-[#4F92F5]'
                          }`}
                        >
                          {formatRelativeReviewTime(rec.nextReviewAt, now)}
                        </span>
                        <span className="rounded-lg bg-[#FFF6E8] px-2 py-0.5 text-[10px] font-bold text-[#C8761A] tabular-nums">
                          {rec.stage + 1}/8
                        </span>
                        {pt.kind === 'choice' && (
                          <span className="rounded-lg bg-[#EEF5FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                            {pt.multi ? '多选' : '单选'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            removeWrongItem(rec.pointId);
                            showToast('已移除');
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B49A86] hover:text-[#E54865] cursor-pointer"
                          aria-label="移除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartPractice({
                              title: pt.topic,
                              pointIds: [pt.id],
                              isReviewSession: true,
                            })
                          }
                          className="rounded-xl bg-[#FFF0F3] px-3 py-1 text-xs font-extrabold text-[#D94B63] cursor-pointer active:scale-95"
                        >
                          抽背
                        </button>
                      </div>
                    </div>

                    <p className="text-sm font-medium text-[#433226] line-clamp-2 leading-relaxed">
                      {pt.content}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap gap-1 min-w-0">
                        {rec.missedWords.slice(0, 3).map((w, i) => (
                          <span
                            key={i}
                            className="rounded-md bg-[#FFF0F3] px-1.5 py-0.5 text-[10px] font-bold text-[#D13352]"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#F5ECE2]">
                          <div
                            className={`h-full rounded-full ${
                              retention < 55
                                ? 'bg-[#E54865]'
                                : retention < 75
                                  ? 'bg-[#F59E3F]'
                                  : 'bg-[#34B37E]'
                            }`}
                            style={{ width: `${retention}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-extrabold text-[#836C5B] tabular-nums">
                          {retention}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {schedule.masteredList.length > 0 && (
        <section className="mochi-card p-3.5">
          <button
            type="button"
            onClick={() => setShowMastered((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <span className="text-sm font-extrabold text-[#433226] flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[#34B37E]" />
              已牢记 ({schedule.masteredList.length})
            </span>
            <span className="text-xs font-bold text-[#836C5B]">{showMastered ? '收起' : '展开'}</span>
          </button>

          {showMastered && (
            <div className="mt-2.5 space-y-2 border-t border-[#F4E9DE] pt-2.5">
              {schedule.masteredList.map((rec) => {
                const pt = pointsById.get(rec.pointId);
                if (!pt) return null;
                return (
                  <div
                    key={rec.pointId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#E9FBF2]/60 px-3 py-2"
                  >
                    <div className="text-xs text-[#433226] truncate flex-1">{pt.content}</div>
                    <button
                      type="button"
                      onClick={() =>
                        onStartPractice({
                          title: pt.topic,
                          pointIds: [pt.id],
                          isReviewSession: true,
                        })
                      }
                      className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#259164] cursor-pointer"
                    >
                      再测
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
