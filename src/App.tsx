import React, { useMemo, useState } from 'react';
import { AppProvider, useAppStore } from './store/useAppStore';
import { UpdateTopBanner } from './components/UpdateTopBanner';
import { IosInstallTip } from './components/IosInstallTip';
import { BottomNav, type TabKey } from './components/BottomNav';
import { HomePage, type PracticeLaunchConfig } from './pages/HomePage';
import { StudyPlanPage } from './pages/StudyPlanPage';
import { PracticePage } from './pages/PracticePage';
import { AudioPlayerPage } from './pages/AudioPlayerPage';
import { ReviewPage } from './pages/ReviewPage';
import { LibraryPage } from './pages/LibraryPage';
import { AboutPage } from './pages/AboutPage';
import { AuthGatePage } from './pages/AuthGatePage';
import { buildReviewSchedule } from './engine/ebbinghaus';
import { findRunningStudyTask, getTodayDateKey, summarizeDatePlan } from './engine/studyPlanEngine';
import { isAudioFeatureEnabled } from './engine/updateService';
import { Mascot } from './components/Mascot';

const MainShell: React.FC = () => {
  const { ready, authSession, ebbinghaus, studyTasks, updateCheck, toastMessage } = useAppStore();
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [practiceConfig, setPracticeConfig] = useState<PracticeLaunchConfig | null>(null);
  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);

  const dueCount = useMemo(() => buildReviewSchedule(ebbinghaus).dueList.length, [ebbinghaus]);
  const todayPlanSummary = useMemo(
    () => summarizeDatePlan(studyTasks, getTodayDateKey()),
    [studyTasks]
  );
  const planPendingCount = Math.max(0, todayPlanSummary.total - todayPlanSummary.done);
  const hasRunningPlan = useMemo(
    () => Boolean(findRunningStudyTask(studyTasks)),
    [studyTasks]
  );
  const hasUpdateDot = Boolean(
    updateCheck?.hasAppUpdate || updateCheck?.hasBundleUpdate || updateCheck?.hasDataUpdate
  );

  if (!ready) {
    return (
      <div className="min-h-screen bg-mochi-dots flex flex-col items-center justify-center gap-3">
        <Mascot mood="happy" size={84} className="animate-float-gentle" />
        <div className="text-sm font-extrabold text-[#433226]">老丢丢正在整理背诵笔记...</div>
      </div>
    );
  }

  if (!authSession) {
    return (
      <div className="relative">
        <UpdateTopBanner />
        {toastMessage && (
          <div className="fixed inset-x-0 bottom-8 z-50 flex justify-center px-4 pointer-events-none">
            <div className="rounded-2xl bg-[#433226]/92 px-4 py-2.5 text-xs font-bold text-[#FFF9F2] shadow-lg backdrop-blur-sm">
              {toastMessage}
            </div>
          </div>
        )}
        <AuthGatePage />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-mochi-dots safe-top relative">
      {/* 服务端版本更新顶部可爱弹窗横幅 */}
      <UpdateTopBanner />

      {/* 轻量底部 Toast */}
      {toastMessage && (
        <div className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 pointer-events-none">
          <div className="rounded-2xl bg-[#433226]/92 px-4 py-2.5 text-xs font-bold text-[#FFF9F2] shadow-lg backdrop-blur-sm">
            {toastMessage}
          </div>
        </div>
      )}

      {/* 页面视图 */}
      {practiceConfig ? (
        <PracticePage
          config={practiceConfig}
          onExit={() => setPracticeConfig(null)}
          onGoReview={() => {
            setPracticeConfig(null);
            setActiveTab('review');
          }}
        />
      ) : (
        <>
          <main className="md:pl-56 lg:pl-64">
            {activeTab === 'home' && (
              <HomePage
                onStartPractice={(cfg) => setPracticeConfig(cfg)}
                onGoReview={() => setActiveTab('review')}
                onGoPlan={() => setActiveTab('plan')}
                onGoAbout={() => setActiveTab('about')}
                hasUpdateDot={hasUpdateDot}
              />
            )}
            {activeTab === 'plan' && <StudyPlanPage />}
            {activeTab === 'audio' && audioEnabled && <AudioPlayerPage />}
            {activeTab === 'review' && (
              <ReviewPage onStartPractice={(cfg) => setPracticeConfig(cfg)} />
            )}
            {activeTab === 'library' && (
              <LibraryPage onStartPractice={(cfg) => setPracticeConfig(cfg)} />
            )}
            {activeTab === 'about' && <AboutPage onBack={() => setActiveTab('home')} />}
          </main>

          <IosInstallTip />
          <BottomNav
            activeTab={activeTab}
            onChange={setActiveTab}
            dueCount={dueCount}
            planPendingCount={planPendingCount}
            hasRunningPlan={hasRunningPlan}
            hasUpdateDot={hasUpdateDot}
            showAudioTab={audioEnabled}
          />
        </>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <MainShell />
    </AppProvider>
  );
};

export default App;
