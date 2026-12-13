import './style.css';

const twoDigits = (number) => String(number).padStart(2, '0');
const directionNames = ['devant', 'avant droite', 'à droite', 'arrière droite', 'derrière', 'arrière gauche', 'à gauche', 'avant gauche'];

function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return twoDigits(Math.floor(whole / 60)) + ':' + twoDigits(whole % 60);
}

function write(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

const resultCopy = {
  paused: ['Mission suspendue', 'En pause', 'R-01 attend votre signal pour reprendre l’exploration.'],
  victory: ['Extraction réussie', 'Victoire', 'R-01 a rejoint le portail avec les cristaux d’énergie.'],
  defeat: ['Signal perdu', 'Défaite', 'L’intégrité de R-01 est tombée à zéro. Relancez la mission pour une nouvelle tentative.'],
};

export function createUI(actions = {}) {
  const byId = (id) => document.getElementById(id);
  const game = byId('game');
  const menu = byId('main-menu');
  const menuOnly = [...game.querySelectorAll('.menu-only')];
  const play = byId('play');
  const playLabel = byId('play-label');
  const loading = byId('loading-number');
  const controls = byId('controls-overlay');
  const controlsButton = byId('controls-button');
  const audioButton = byId('audio-button');
  const pauseButton = byId('pause-button');
  const settingsButton = byId('settings-button');
  const settingsOverlay = byId('settings-overlay');
  const difficultySetting = byId('difficulty-setting');
  const qualitySetting = byId('quality-setting');
  const reducedMotionSetting = byId('reduced-motion-setting');
  const aimAssistSetting = byId('aim-assist-setting');
  const pulseKeySetting = byId('pulse-key-setting');
  const tutorial = byId('tutorial-card');
  const tutorialTitle = byId('tutorial-title');
  const tutorialCopy = byId('tutorial-copy');
  const minimap = byId('minimap');
  const minimapContext = minimap?.getContext('2d');
  const stateOverlay = byId('state-overlay');
  const resume = byId('resume-button');
  const restart = byId('restart-button');
  const hud = byId('hud');
  const healthTrack = hud.querySelector('.health-track');
  const vitals = hud.querySelector('.hud-vitals');
  const healthBar = byId('health-bar');
  const pulse = byId('pulse-button');
  const bearingArrow = byId('bearing-arrow');
  const notice = byId('hud-notice');
  const flash = byId('damage-flash');
  const values = Object.fromEntries([
    'health-value', 'time-value', 'score-value', 'crystal-value', 'objective-label', 'objective-distance',
    'brief-total', 'pulse-status', 'result-score', 'result-time', 'result-crystals',
  ].map((id) => [id, byId(id)]));
  let screen = 'menu';
  let resumeAfterControls = false;
  let muted = false;
  let ready = false;
  let noticeTimer;
  let flashTimer;
  let selectedSector = 1;
  let tutorialStage = 0;
  let tutorialTimer = 0;

  // Browsers in private mode can disable local storage.
  try { muted = localStorage.getItem('robot-odyssey-muted') === '1'; } catch {}
  function showAudioSetting() {
    const label = muted ? 'Activer le son' : 'Couper le son';
    audioButton.setAttribute('aria-pressed', String(muted));
    audioButton.setAttribute('aria-label', label);
    audioButton.title = label;
    write(byId('audio-label'), muted ? 'Son coupé' : 'Son activé');
  }
  showAudioSetting();
  // main.js can read this value once the audio system is ready.
  function setMuted(value) {
    muted = Boolean(value);
    showAudioSetting();
  }
  audioButton.addEventListener('click', () => {
    setMuted(!muted);
    try { localStorage.setItem('robot-odyssey-muted', muted ? '1' : '0'); } catch {}
    actions.onMute?.(muted);
  });

  for (const button of game.querySelectorAll('.mission-choice')) {
    button.addEventListener('click', () => {
      if (button.disabled) return;
      selectedSector = Number(button.dataset.sector);
      game.querySelectorAll('.mission-choice').forEach(choice => choice.classList.toggle('active', choice === button));
      write(byId('brief-total'), selectedSector === 1 ? '6' : '6');
      actions.onSector?.(selectedSector);
    });
  }

  function openSettings() {
    settingsOverlay.hidden = false;
    byId('close-settings').focus({ preventScroll: true });
  }
  function closeSettings() {
    settingsOverlay.hidden = true;
    settingsButton.focus({ preventScroll: true });
  }
  settingsButton.addEventListener('click', openSettings);
  byId('close-settings').addEventListener('click', closeSettings);
  settingsOverlay.addEventListener('click', event => { if (event.target === settingsOverlay) closeSettings(); });
  byId('save-settings').addEventListener('click', () => {
    actions.onDifficulty?.(difficultySetting.value);
    actions.onSettings?.({
      quality: qualitySetting.value,
      reducedMotion: reducedMotionSetting.checked,
      aimAssist: aimAssistSetting.checked,
      rebinds: { pulse: pulseKeySetting.value },
    });
    document.documentElement.classList.toggle('reduce-motion', reducedMotionSetting.checked);
    closeSettings();
  });

  function clearNotice() {
    notice.classList.remove('visible');
    flash.classList.remove('visible');
    notice.textContent = '';
    clearTimeout(noticeTimer);
    clearTimeout(flashTimer);
  }
  function setScreen(next) {
    if (next === 'won') next = 'victory';
    if (next === 'lost') next = 'defeat';
    const changed = screen !== next;
    screen = next;
    game.dataset.screen = next;
    const isMenu = next === 'menu';
    const playing = next === 'playing';
    if (playing && changed) tutorialTimer = 0;
    menu.hidden = !isMenu;
    for (const part of menuOnly) part.hidden = !isMenu;
    hud.hidden = !playing;
    pauseButton.hidden = !playing;
    const copy = resultCopy[next];
    stateOverlay.hidden = !copy;
    if (copy) {
      write(byId('state-sector'), copy[0]);
      write(byId('state-title'), copy[1]);
      write(byId('state-description'), copy[2]);
      const paused = next === 'paused';
      byId('result-stats').hidden = paused;
      resume.hidden = !paused;
      restart.className = paused ? 'secondary' : 'primary';
      if (changed && controls.hidden) (paused ? resume : restart).focus({ preventScroll: true });
    }
    if (changed) {
      clearNotice();
      if (isMenu && ready) play.focus({ preventScroll: true });
    }
  }
  function openControls() {
    resumeAfterControls = screen === 'playing';
    if (resumeAfterControls) actions.onPause?.();
    controls.hidden = false;
    byId('close-controls').focus({ preventScroll: true });
  }
  function closeControls() {
    controls.hidden = true;
    if (resumeAfterControls) actions.onResume?.();
    else controlsButton.focus({ preventScroll: true });
    resumeAfterControls = false;
  }
  play.addEventListener('click', () => actions.onStart?.());
  pauseButton.addEventListener('click', () => actions.onPause?.());
  resume.addEventListener('click', () => actions.onResume?.());
  restart.addEventListener('click', () => actions.onRestart?.());
  byId('menu-button').addEventListener('click', () => actions.onMenu?.());
  controlsButton.addEventListener('click', openControls);
  byId('close-controls').addEventListener('click', closeControls);
  byId('controls-done').addEventListener('click', closeControls);
  controls.addEventListener('click', (event) => { if (event.target === controls) closeControls(); });
  pulse.addEventListener('click', () => actions.onPulse?.());
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (event.code === 'Escape') {
      if (!settingsOverlay.hidden) { closeSettings(); event.preventDefault(); event.stopImmediatePropagation(); return; }
      if (!controls.hidden) closeControls();
      else if (screen === 'playing') actions.onPause?.();
      else if (screen === 'paused') actions.onResume?.();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    if (!controls.hidden && event.code === 'Tab') {
      const first = byId('close-controls');
      const last = byId('controls-done');
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }, true);
  for (const button of game.querySelectorAll('[data-input]')) {
    const release = () => actions.onTouchInput?.(button.dataset.input, false);
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      actions.onTouchInput?.(button.dataset.input, true);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('lostpointercapture', release);
  }
  function update(state = {}) {
    const health = Math.max(0, Math.min(100, Math.ceil(state.health ?? 100)));
    const target = state.target ?? state.totalCrystals ?? 6;
    const crystals = state.crystals ?? 0;
    const score = state.score ?? 0;
    const time = formatTime(state.elapsed);
    const collected = crystals + ' / ' + target;
    const cooldown = Math.max(0, state.pulseCooldown ?? 0);
    const healthPct = health + '%';
    if (healthBar.style.width !== healthPct) {
      healthBar.style.width = healthPct;
      healthTrack.setAttribute('aria-valuenow', health);
      vitals.dataset.damage = String(health < 35);
    }
    write(values['health-value'], health + ' %');
    write(values['brief-total'], target);
    write(values['score-value'], String(score).padStart(6, '0'));
    write(values['crystal-value'], collected);
    write(values['time-value'], time);
    write(values['objective-label'], crystals >= target ? 'Rejoindre le portail' : 'Collecter les cristaux');
    const distance = state.distance ?? state.objectiveDistance;
    const destination = crystals >= target ? 'Portail à ' : 'Cristal à ';
    let guidance = Number.isFinite(distance) ? destination + Math.round(distance) + ' m' : '';
    const hasBearing = Number.isFinite(state.objectiveBearing) && Number.isFinite(state.heading);
    bearingArrow.hidden = !hasBearing;
    if (hasBearing) {
      const bearing = ((Math.round(state.objectiveBearing - state.heading) % 360) + 360) % 360;
      const rotation = 'rotate(' + bearing + 'deg)';
      if (bearingArrow.style.transform !== rotation) bearingArrow.style.transform = rotation;
      guidance += (guidance ? ' · ' : '') + directionNames[Math.round(bearing / 45) % 8];
    }
    write(values['objective-distance'], guidance);
    write(values['pulse-status'], cooldown > 0.05 ? Math.ceil(cooldown) + ' S' : 'PRÊTE');
    pulse.disabled = cooldown > 0.05;
    write(values['result-time'], time);
    write(values['result-score'], score);
    write(values['result-crystals'], collected);

    tutorialTimer += 0.1;
    if (screen === 'playing' && state.tutorial !== false) {
      if (tutorialTimer >= 0 && tutorialTimer < 3.5) {
        tutorial.hidden = false;
        write(tutorialTitle, 'Collectez les cristaux');
        write(tutorialCopy, 'Suivez la boussole et récupérez les 6 cristaux d’énergie.');
      } else if (tutorialTimer >= 3.5 && tutorialTimer < 7) {
        write(tutorialTitle, 'Sentez l’impulsion');
        write(tutorialCopy, 'Appuyez sur E pour neutraliser une sentinelle à portée.');
      } else if (tutorialTimer >= 7 && tutorialTimer < 11) {
        write(tutorialTitle, 'Atteignez le portail');
        write(tutorialCopy, 'Une fois tous les cristaux collectés, rejoignez le portail.');
      } else {
        tutorial.hidden = true;
      }
    } else {
      tutorial.hidden = true;
    }
    drawMinimap(state);
  }
  function drawMinimap(state) {
    if (!minimapContext || minimap.hidden) return;
    const ctx = minimapContext;
    ctx.clearRect(0, 0, 180, 180);
    ctx.fillStyle = 'rgba(18, 28, 28, .92)';
    ctx.fillRect(0, 0, 180, 180);
    ctx.strokeStyle = 'rgba(145, 232, 220, .36)';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, 164, 164);
    const map = (value, min, max) => 90 + ((value - (min + max) / 2) / (max - min)) * 164;
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255, 120, 47, .55)';
    ctx.moveTo(map(0, -18, 18), map(20, -54, 20));
    ctx.lineTo(map(0, -18, 18), map(7, -54, 20));
    ctx.lineTo(map(-2, -18, 18), map(-4, -54, 20));
    ctx.lineTo(map(2.5, -18, 18), map(-14, -54, 20));
    ctx.lineTo(map(-2, -18, 18), map(-32, -54, 20));
    ctx.lineTo(map(0, -18, 18), map(-48, -54, 20));
    ctx.stroke();
    for (const crystal of state.crystalPositions || []) {
      ctx.fillStyle = crystal.active ? '#91e8dc' : '#59605b';
      ctx.beginPath();
      ctx.arc(map(crystal.x, -18, 18), map(crystal.z, -54, 20), crystal.active ? 3 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#54ffee';
    ctx.beginPath();
    ctx.arc(map(0, -18, 18), map(-48, -54, 20), 4, 0, Math.PI * 2);
    ctx.fill();
    if (state.position) {
      ctx.save();
      ctx.translate(map(state.position.x, -18, 18), map(state.position.z, -54, 20));
      ctx.rotate(((state.heading || 0) * Math.PI) / 180);
      ctx.fillStyle = '#ff782f';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4, 5);
      ctx.lineTo(0, 3);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  function notify(type) {
    if (screen !== 'playing') return;
    if (type === 'damage') {
      flash.classList.add('visible');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => flash.classList.remove('visible'), 240);
    }
    const text = {
      collect: 'Cristal récupéré',
      kill: 'Sentinelle neutralisée',
      unlocked: 'Portail d’extraction activé',
      contextLost: 'Connexion WebGL interrompue',
      contextRestored: 'Connexion WebGL restaurée',
    }[type];
    if (!text) return;
    write(notice, text);
    notice.classList.add('visible');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.remove('visible'), 1750);
  }
  function setProgress(progress, stars = 0) {
    if (progress.difficulty) difficultySetting.value = progress.difficulty;
    if (progress.settings) {
      qualitySetting.value = progress.settings.quality || 'balanced';
      reducedMotionSetting.checked = Boolean(progress.settings.reducedMotion);
      aimAssistSetting.checked = progress.settings.aimAssist !== false;
      pulseKeySetting.value = progress.settings.rebinds?.pulse || 'KeyE';
      document.documentElement.classList.toggle('reduce-motion', Boolean(progress.settings.reducedMotion));
    }
    for (const button of game.querySelectorAll('.mission-choice')) {
      const sector = Number(button.dataset.sector);
      const unlocked = sector <= (progress.unlockedSector || 1);
      button.disabled = !unlocked;
      button.classList.toggle('locked', !unlocked);
      const starText = progress.sectorStars[sector] ? `${progress.sectorStars[sector]} ★` : (unlocked ? 'DISPO' : 'VERROUILLÉ');
      button.dataset.status = starText;
    }
    if (stars > 0) write(byId('state-sector'), `SECTEUR ${selectedSector} · ${stars} ÉTOILE${stars > 1 ? 'S' : ''}`);
  }
  function setLoading(percent) {
    if (!ready) write(loading, Math.round(Math.max(0, Math.min(100, percent || 0))) + ' %');
  }
  function setReady() {
    ready = true;
    play.disabled = false;
    write(playLabel, 'Jouer');
    loading.hidden = true;
    byId('load-error').hidden = true;
  }
  function setError(message) {
    ready = false;
    play.disabled = true;
    write(playLabel, 'Indisponible');
    loading.hidden = true;
    const node = byId('load-error');
    write(node, message || 'Le chargement du secteur a échoué. Rechargez la page pour réessayer.');
    node.hidden = false;
  }
  setScreen('menu');
  return {
    setScreen, update, setLoading, setReady, setError, notify, setMuted, setProgress,
    get muted() { return muted; },
    get selectedSector() { return selectedSector; },
  };
}
