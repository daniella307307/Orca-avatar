import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useActivityHistory } from '../../activity/history';
import { reachedAchievements, type MilestoneStats } from './achievements';
import type { CatalogItem } from './catalog';
import { useMusePreferences } from './preferences';

export function useMilestones() {
  const history = useActivityHistory(
    useShallow((s) => ({ modulesVisited: s.modulesVisited, daysActive: s.daysActive, interactions: s.interactions })),
  );
  const prefs = useMusePreferences(
    useShallow((s) => ({ lookChanges: s.lookChanges, environmentsVisited: s.environmentsVisited })),
  );
  return useMemo(() => {
    const stats: MilestoneStats = { ...history, ...prefs };
    const reached = reachedAchievements(stats);
    const isUnlocked = (item: CatalogItem<string>) => !item.unlock || reached.has(item.unlock);
    return { stats, reached, isUnlocked };
  }, [history, prefs]);
}
