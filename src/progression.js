const STORAGE_KEY = 'robot-odyssey-progress-v1';

const defaults = {
  unlockedSector: 1,
  sectorStars: {},
  bestScores: {},
  bestTimes: {},
  completedObjectives: {},
  difficulty: 'standard',
  muted: false,
  settings: {
    quality: 'balanced',
    reducedMotion: false,
    aimAssist: true,
    rebinds: {},
  },
};

export function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return {
      ...defaults,
      ...saved,
      sectorStars: { ...defaults.sectorStars, ...(saved?.sectorStars || {}) },
      bestScores: { ...defaults.bestScores, ...(saved?.bestScores || {}) },
      bestTimes: { ...defaults.bestTimes, ...(saved?.bestTimes || {}) },
      completedObjectives: { ...defaults.completedObjectives, ...(saved?.completedObjectives || {}) },
      settings: { ...defaults.settings, ...(saved?.settings || {}) },
    };
  } catch {
    return structuredClone(defaults);
  }
}

export function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Private browsing can disable storage; gameplay remains fully usable.
  }
}

export function completeSector(progress, sectorId, result) {
  const previousScore = progress.bestScores[sectorId] || 0;
  const previousTime = progress.bestTimes[sectorId];
  progress.bestScores[sectorId] = Math.max(previousScore, result.score);
  if (!previousTime || result.elapsed < previousTime) progress.bestTimes[sectorId] = result.elapsed;

  let stars = 1;
  if (result.health >= 50) stars++;
  if (result.elapsed <= 150 && result.health > 0) stars++;
  progress.sectorStars[sectorId] = Math.max(progress.sectorStars[sectorId] || 0, stars);
  progress.unlockedSector = Math.max(progress.unlockedSector, Math.min(3, sectorId + 1));
  saveProgress(progress);
  return stars;
}
