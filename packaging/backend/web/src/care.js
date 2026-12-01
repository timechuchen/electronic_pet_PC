const $ = id => document.getElementById(id);
const replies = {
  feed: ['嗯，好吃！谢谢你给我留了一口。', '我吃饱啦，点心留着下次一起吃吧。'],
  water: ['咕嘟……喝过水，舒服多了。', '我现在不渴，等会儿再喝吧。'],
  pet: ['好舒服，再这样待一会儿吧。', '嘿嘿，我还记得刚才那一下。'],
  presence: ['不知不觉，我们又一起待了一会儿。'],
};

export function initCare({desktop, request, onSpeech, nativePresence}) {
  const panel = $('care-panel'), toggle = $('care-toggle'), bubble = $('care-bubble');
  const feedback = $('care-feedback'), buttons = [...panel.querySelectorAll('[data-care]')];
  let available = false, busy = false, lastSequence, details, hideTimer;
  let presenceId, presenceMark, presencePending = false, visibilityRevision = 0;

  function setOpen(open, returnFocus = false) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    bubble.setAttribute('aria-hidden', String(open));
    if (returnFocus) toggle.focus();
  }
  if (desktop) {
    $('desktop-care-host').append(panel);
    setOpen(false);
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      setOpen(open);
      if (open) panel.focus();
    });
    document.addEventListener('pointerdown', event => {
      if (!panel.hidden && !panel.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false, true);
      }
    }, true);
  }

  function showFeedback(message, outcome) {
    feedback.textContent = message;
    feedback.dataset.outcome = outcome;
  }
  function update(care) {
    if (!care) return;
    const {points, level, level_start: start, next_points: next, next_level: nextLevel,
      fullness, hydration, today_minutes: minutes, step_minutes: step, limit_minutes: limit, moment} = care;
    const sequence = moment?.sequence ?? 0;
    if (lastSequence !== undefined && sequence < lastSequence) return;
    const key = [points, fullness, hydration, minutes].join('/');
    if (key !== details) {
      details = key;
      $('care-level').textContent = level;
      $('care-points').textContent = `好感 ${points}`;
      const progress = $('care-progress');
      progress.max = next === null ? 1 : next - start;
      progress.value = next === null ? 1 : points - start;
      progress.setAttribute('aria-valuetext', next === null ? level : `再攒 ${next - points} 点好感成为${nextLevel}`);
      $('care-next').textContent = next === null ? '已经是朝夕相伴的老朋友啦。' : `再攒 ${next - points} 点，就到「${nextLevel}」`;
      for (const [id, value] of [['fullness', fullness], ['hydration', hydration]]) {
        $(`care-${id}`).textContent = `${value}%`;
        $(`care-${id}-meter`).value = value;
      }
      $('care-today').textContent = minutes >= limit
        ? `今日共度已满 ${limit} 分钟 · 今天的时长好感已攒满`
        : `今日共度 ${minutes} / ${limit} 分钟 · 每 ${step} 分钟好感 +2`;
    }
    if (lastSequence === undefined) {
      lastSequence = sequence;
      return;
    }
    if (!moment || sequence === lastSequence) return;
    lastSequence = sequence;
    const line = replies[moment.kind][moment.outcome === 'accepted' ? 0 : 1];
    const message = [line, moment.added && `好感 +${moment.added}`,
      moment.level_up && `成为「${moment.level_up}」`].filter(Boolean).join(' · ');
    showFeedback(message, moment.outcome);
    if (desktop) {
      bubble.textContent = message;
      bubble.hidden = false;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { bubble.hidden = true; }, 4600);
    } else {
      onSpeech(message);
    }
  }
  function setAvailable(value) {
    const changed = value !== available;
    available = value;
    for (const button of buttons) {
      if (button.disabled !== !value) button.disabled = !value;
      if (button.getAttribute('aria-disabled') !== String(busy)) button.setAttribute('aria-disabled', String(busy));
    }
    if (changed && value) void heartbeat();
    else if (changed) resetPresence();
  }
  for (const button of buttons) button.addEventListener('click', async () => {
    if (!available || busy) return;
    busy = true;
    setAvailable(available);
    try {
      const care = await request({type: button.dataset.care});
      // Reveal the character for its one-shot gesture. The response stays
      // in the bubble and can also be read again by reopening the panel.
      if (desktop && !panel.hidden && care.moment?.outcome === 'accepted' && ($('ai-bubble')?.hidden ?? true)) {
        setOpen(false, true);
      }
      update(care);
    } catch {
      showFeedback('暂时没收到兰洛的回应，稍后再试试。', 'error');
    } finally {
      busy = false;
      setAvailable(available);
    }
  });

  function resetPresence() {
    visibilityRevision++;
    presenceId = presenceMark = undefined;
  }
  async function heartbeat() {
    if (!available || presencePending || document.visibilityState !== 'visible' || (!desktop && !document.hasFocus())) return;
    const revision = visibilityRevision;
    presencePending = true;
    try {
      const mark = nativePresence ? await nativePresence() : 0;
      if (revision !== visibilityRevision) return;
      if (mark === null) { resetPresence(); return; }
      if (!presenceId || mark !== presenceMark) {
        presenceId = crypto.randomUUID();
        presenceMark = mark;
      }
      await request({type: 'presence', client: presenceId});
    } catch {
      resetPresence(); // Do not credit time when disconnected.
    } finally {
      presencePending = false;
    }
  }
  function visibilityChanged() { resetPresence(); void heartbeat(); }
  document.addEventListener('visibilitychange', visibilityChanged);
  if (!desktop) {
    window.addEventListener('focus', visibilityChanged);
    window.addEventListener('blur', resetPresence);
  }
  const timer = setInterval(heartbeat, 15000);
  return {
    update,
    setAvailable,
    isEngaged: () => desktop && (!panel.hidden || !bubble.hidden),
    resetSequence: () => { lastSequence = undefined; },
    dispose: () => { clearInterval(timer); clearTimeout(hideTimer); },
  };
}
