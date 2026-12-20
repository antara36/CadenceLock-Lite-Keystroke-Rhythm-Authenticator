'use strict';

const STORAGE_KEY = 'cadencelock.profile.v1';
const MAX_CHARS = 32;
const MIN_CHARS = 4;
const PASS_THRESHOLD = 75;

const els = {
  enrollMode: document.getElementById('enrollMode'), verifyMode: document.getElementById('verifyMode'),
  modeDescription: document.getElementById('modeDescription'), captureTitle: document.getElementById('captureTitle'),
  captureSubtitle: document.getElementById('captureSubtitle'), phraseHint: document.getElementById('phraseHint'),
  captureForm: document.getElementById('captureForm'), phraseInput: document.getElementById('phraseInput'),
  inputCount: document.getElementById('inputCount'), inputState: document.getElementById('inputState'),
  inputHelp: document.getElementById('inputHelp'), submitAttempt: document.getElementById('submitAttempt'),
  submitLabel: document.getElementById('submitLabel'), clearInput: document.getElementById('clearInput'),
  sampleTrack: document.getElementById('sampleTrack'), inlineMessage: document.getElementById('inlineMessage'),
  tolerance: document.getElementById('tolerance'), toleranceValue: document.getElementById('toleranceValue'),
  normalizedMode: document.getElementById('normalizedMode'), strictMode: document.getElementById('strictMode'),
  comparisonHelp: document.getElementById('comparisonHelp'), profileIndicator: document.getElementById('profileIndicator'),
  profileName: document.getElementById('profileName'), profileMeta: document.getElementById('profileMeta'),
  profileProgress: document.getElementById('profileProgress'), chartEmpty: document.getElementById('chartEmpty'),
  cadenceChart: document.getElementById('cadenceChart'), gapCount: document.getElementById('gapCount'),
  chartModeLabel: document.getElementById('chartModeLabel'), unitLabel: document.getElementById('unitLabel'),
  resultPanel: document.getElementById('resultPanel'), resultIcon: document.getElementById('resultIcon'),
  resultKicker: document.getElementById('resultKicker'), resultTitle: document.getElementById('resultTitle'),
  resultText: document.getElementById('resultText'), scoreValue: document.getElementById('scoreValue'),
  historyList: document.getElementById('historyList'), historyCount: document.getElementById('historyCount')
};

let mode = 'enroll';
let comparisonMode = 'normalized';
let profile = loadProfile();
let enrollmentSamples = [];
let enrollmentPhrase = '';
let typedChars = [];
let timestamps = [];
let attemptHistory = [];
let lastIntervals = [];
let lastExpected = [];
let lastVerification = null;
let attemptSubmitted = false;

function loadProfile() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (typeof parsed.phrase !== 'string' || !Array.isArray(parsed.intervals) ||
        parsed.intervals.some(n => !Number.isFinite(n) || n < 0) ||
        parsed.intervals.length !== Math.max(0, parsed.phrase.length - 1)) return null;
    return parsed;
  } catch (error) {
    console.warn('CadenceLock could not load the saved profile:', error);
    return null;
  }
}

function saveProfile(nextProfile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProfile));
    profile = nextProfile;
    return true;
  } catch (error) {
    showMessage('Could not save the profile. Check browser storage permissions.', 'error');
    console.error('CadenceLock could not save the profile:', error);
    return false;
  }
}

function getIntervals(times) {
  const deltas = [];
  for (let i = 1; i < times.length; i += 1) deltas.push(Math.max(0, times[i] - times[i - 1]));
  return deltas;
}

function normalize(values) {
  if (!values.length) return [];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (mean <= 0) return values.map(() => 0);
  return values.map(value => value / mean);
}

/* A gap receives 100% when exact and falls linearly to 0% at or beyond
   the allowed deviation. The normalized mode uses a tiny numerical floor;
   the strict mode uses a 1 ms floor to avoid division by zero. */
function scoreRhythm(expectedRaw, actualRaw, tolerancePercent, selectedMode) {
  if (!expectedRaw.length || expectedRaw.length !== actualRaw.length) return { score: 0, perGap: [] };
  const expected = selectedMode === 'normalized' ? normalize(expectedRaw) : expectedRaw;
  const actual = selectedMode === 'normalized' ? normalize(actualRaw) : actualRaw;
  const requestedTolerance = Number(tolerancePercent);
  const tolerance = (Number.isFinite(requestedTolerance) ? Math.max(1, Math.min(100, requestedTolerance)) : 50) / 100;
  const floor = selectedMode === 'normalized' ? 1e-9 : 1;
  const perGap = expected.map((expectedGap, index) => {
    const denominator = Math.max(Math.abs(expectedGap) * tolerance, floor);
    return Math.max(0, 1 - Math.abs(actual[index] - expectedGap) / denominator);
  });
  return {
    score: Math.round((perGap.reduce((sum, value) => sum + value, 0) / perGap.length) * 100),
    perGap
  };
}

function showMessage(message, type = '') {
  els.inlineMessage.textContent = message;
  els.inlineMessage.className = `inline-message ${type}`.trim();
}

function setResult(state, title, description, score) {
  els.resultPanel.classList.remove('granted', 'denied');
  if (state === 'granted') els.resultPanel.classList.add('granted');
  if (state === 'denied') els.resultPanel.classList.add('denied');
  els.resultIcon.textContent = state === 'granted' ? '✓' : state === 'denied' ? '×' : '◎';
  els.resultKicker.textContent = state === 'granted' ? 'ACCESS GRANTED' : state === 'denied' ? 'ACCESS DENIED' : 'AUTHENTICATION STATUS';
  els.resultTitle.textContent = title;
  els.resultText.textContent = description;
  els.scoreValue.textContent = score;
}

function updateInputState() {
  els.inputCount.textContent = `${typedChars.length} / ${MAX_CHARS}`;
  els.inputState.textContent = typedChars.length ? 'CAPTURING RHYTHM' : 'AWAITING INPUT';
}

function renderCadence(expectedRaw, actualRaw) {
  lastExpected = expectedRaw.slice();
  lastIntervals = actualRaw.slice();
  const hasData = actualRaw.length > 0;
  els.chartEmpty.hidden = hasData;
  els.cadenceChart.hidden = !hasData;
  els.gapCount.textContent = `${actualRaw.length} INTERVAL${actualRaw.length === 1 ? '' : 'S'} CAPTURED`;
  const normalized = comparisonMode === 'normalized';
  els.chartModeLabel.textContent = normalized ? 'NORMALIZED RHYTHM' : 'STRICT MILLISECOND';
  els.unitLabel.textContent = normalized ? 'RELATIVE INTERVAL / RATIO' : 'INTER-KEY GAP / MS';
  els.cadenceChart.replaceChildren();
  if (!hasData) return;
  const expected = normalized ? normalize(expectedRaw) : expectedRaw;
  const actual = normalized ? normalize(actualRaw) : actualRaw;
  const maxValue = Math.max(1e-9, ...expected, ...actual);
  actual.forEach((value, index) => {
    const column = document.createElement('div');
    column.className = 'gap-column';
    const bars = document.createElement('div');
    bars.className = 'bars';
    const expectedBar = document.createElement('span');
    expectedBar.className = 'bar expected';
    const hasExpected = Number.isFinite(expected[index]);
    expectedBar.hidden = !hasExpected;
    expectedBar.style.height = `${hasExpected ? Math.max(2, (expected[index] / maxValue) * 100) : 0}%`;
    expectedBar.title = hasExpected ? (normalized ? `Expected relative gap ${index + 1}: ${expected[index].toFixed(2)}×` : `Expected gap ${index + 1}: ${expected[index].toFixed(1)} ms`) : 'No enrolled comparison available yet';
    const actualBar = document.createElement('span');
    actualBar.className = 'bar actual';
    actualBar.style.height = `${Math.max(2, (value / maxValue) * 100)}%`;
    actualBar.title = normalized ? `Actual relative gap ${index + 1}: ${value.toFixed(2)}×` : `Actual gap ${index + 1}: ${value.toFixed(1)} ms`;
    bars.append(expectedBar, actualBar);
    const indexLabel = document.createElement('span');
    indexLabel.className = 'gap-index';
    indexLabel.textContent = String(index + 1).padStart(2, '0');
    const deltaLabel = document.createElement('span');
    deltaLabel.className = 'gap-delta';
    deltaLabel.textContent = hasExpected ? `${Math.round(Math.abs(actual[index] - expected[index]) / Math.max(Math.abs(expected[index]), 1e-9) * 100)}%` : '—';
    column.append(bars, indexLabel, deltaLabel);
    els.cadenceChart.append(column);
  });
}

function renderSampleTrack() {
  els.sampleTrack.querySelectorAll('.sample-step').forEach((step, index) => {
    step.classList.toggle('done', index < enrollmentSamples.length);
    step.classList.toggle('current', index === enrollmentSamples.length);
  });
}

function updateProfileCard() {
  if (profile) {
    els.profileIndicator.textContent = 'ENROLLED';
    els.profileIndicator.classList.add('ready');
    els.profileName.textContent = profile.phrase.replace(/./g, '•');
    els.profileMeta.textContent = `${profile.phrase.length} characters · ${profile.intervals.length} timing intervals saved`;
    els.profileProgress.style.width = '100%';
  } else {
    els.profileIndicator.textContent = enrollmentSamples.length ? `${enrollmentSamples.length}/3 SAMPLES` : 'NOT SET';
    els.profileIndicator.classList.remove('ready');
    els.profileName.textContent = enrollmentPhrase ? 'Enrollment in progress' : 'No rhythm enrolled';
    els.profileMeta.textContent = enrollmentPhrase ? `${enrollmentSamples.length} of 3 rhythm samples captured.` : 'Complete 3 enrollment samples to create a profile.';
    els.profileProgress.style.width = `${(enrollmentSamples.length / 3) * 100}%`;
  }
}

function resetAttempt(focus = true) {
  attemptSubmitted = false;
  lastVerification = null;
  typedChars = [];
  timestamps = [];
  els.phraseInput.value = '';
  updateInputState();
  renderCadence([], []);
  if (focus && !els.phraseInput.disabled) els.phraseInput.focus();
}

function setMode(nextMode) {
  mode = nextMode;
  resetAttempt(false);
  lastVerification = null;
  els.enrollMode.classList.toggle('active', mode === 'enroll');
  els.verifyMode.classList.toggle('active', mode === 'verify');
  els.enrollMode.setAttribute('aria-pressed', String(mode === 'enroll'));
  els.verifyMode.setAttribute('aria-pressed', String(mode === 'verify'));
  const enrolled = Boolean(profile);
  if (mode === 'enroll') {
    els.captureTitle.textContent = 'ENROLL YOUR RHYTHM';
    els.captureSubtitle.textContent = `Sample ${Math.min(enrollmentSamples.length + 1, 3)} of 3 · Type the same phrase each time`;
    els.modeDescription.textContent = 'Create your rhythm profile by typing the same passphrase three times.';
    els.submitLabel.textContent = 'RECORD SAMPLE';
    els.phraseHint.textContent = enrollmentPhrase ? 'Repeat your original phrase' : 'Use 4 or more characters';
    els.inputHelp.textContent = 'Type naturally. Your keystroke timing is captured as you go.';
    els.sampleTrack.hidden = false;
    renderSampleTrack();
    showMessage(enrollmentPhrase ? `Continue enrollment: sample ${enrollmentSamples.length + 1} of 3.` : 'Enter a passphrase to begin your first sample.');
  } else {
    els.captureTitle.textContent = 'VERIFY YOUR IDENTITY';
    els.captureSubtitle.textContent = enrolled ? 'Type your enrolled passphrase using your usual rhythm' : 'No profile found · Enroll before verifying';
    els.modeDescription.textContent = 'Test your identity by reproducing your enrolled passphrase and typing rhythm.';
    els.submitLabel.textContent = 'VERIFY IDENTITY';
    els.phraseHint.textContent = enrolled ? 'Your enrolled phrase is required' : 'Enrollment required';
    els.inputHelp.textContent = enrolled ? 'Your text and rhythm are checked against your saved profile.' : 'Switch to Enroll and create a rhythm profile first.';
    els.sampleTrack.hidden = true;
    showMessage(enrolled ? 'Ready for a verification attempt.' : 'No saved profile. Complete enrollment first.', enrolled ? '' : 'error');
  }
  els.phraseInput.disabled = mode === 'verify' && !enrolled;
  els.submitAttempt.disabled = mode === 'verify' && !enrolled;
  updateProfileCard();
  setResult('neutral', 'Awaiting verification', enrolled ? 'Complete an attempt to see your similarity score.' : 'Complete enrollment to activate rhythm verification.', '—');
}

function recordCharacter(character, time = performance.now()) {
  if (!character || character.length !== 1 || typedChars.length >= MAX_CHARS) return;
  attemptSubmitted = false;
  // A new keystroke starts a fresh in-progress attempt. Never let slider or
  // comparison-mode changes repaint the previous verification over live input.
  lastVerification = null;
  setResult('neutral', 'Attempt in progress', 'Keep typing, then submit to check your passphrase and rhythm.', '—');
  if (mode === 'verify' && profile && typedChars.length < profile.phrase.length && character !== profile.phrase[typedChars.length]) {
    showMessage('That character differs from the enrolled passphrase. You can correct it with Backspace.', 'error');
  }
  typedChars.push(character);
  timestamps.push(time);
  els.phraseInput.value = typedChars.join('');
  moveCaretToEnd();
  updateInputState();
  const actual = getIntervals(timestamps);
  const expected = mode === 'verify' && profile ? profile.intervals.slice(0, actual.length) : [];
  renderCadence(expected, actual);
  if (typedChars.length === 1) showMessage('Rhythm capture started. Keep typing naturally.');
}

function moveCaretToEnd() {
  const end = els.phraseInput.value.length;
  try { els.phraseInput.setSelectionRange(end, end); } catch (_) { /* Some mobile input types do not support selection ranges. */ }
}

function removeLastCharacter() {
  if (!typedChars.length) return;
  attemptSubmitted = false;
  // Editing also invalidates the previous completed verification result.
  lastVerification = null;
  setResult('neutral', 'Attempt in progress', 'Your corrected keystrokes are being captured. Submit when ready.', '—');
  typedChars.pop();
  timestamps.pop();
  els.phraseInput.value = typedChars.join('');
  moveCaretToEnd();
  updateInputState();
  const actual = getIntervals(timestamps);
  const expected = mode === 'verify' && profile ? profile.intervals.slice(0, actual.length) : [];
  renderCadence(expected, actual);
  /* The next interval is measured from the last remaining character. Thus a
     correction pause is included in the next gap; this is intentional. */
}

function recordEnrollment(intervals) {
  const currentPhrase = typedChars.join('');
  if (currentPhrase.length < MIN_CHARS || !intervals.length) {
    showMessage(`Passphrase must contain at least ${MIN_CHARS} characters.`, 'error');
    return;
  }
  if (!enrollmentPhrase) enrollmentPhrase = currentPhrase;
  if (currentPhrase !== enrollmentPhrase) {
    showMessage('This sample does not match the original passphrase. Clear and try again.', 'error');
    return;
  }
  enrollmentSamples.push(intervals.slice());
  renderSampleTrack();
  updateProfileCard();
  if (enrollmentSamples.length < 3) {
    showMessage(`Sample ${enrollmentSamples.length} saved. Type the same phrase again for sample ${enrollmentSamples.length + 1}.`, 'success');
    els.captureSubtitle.textContent = `Sample ${enrollmentSamples.length + 1} of 3 · Repeat the same phrase`;
    resetAttempt();
    return;
  }
  const intervalCount = enrollmentSamples[0].length;
  if (enrollmentSamples.some(sample => sample.length !== intervalCount)) {
    enrollmentSamples = [];
    enrollmentPhrase = '';
    renderSampleTrack();
    updateProfileCard();
    showMessage('Samples had inconsistent lengths. Please enroll again.', 'error');
    resetAttempt();
    return;
  }
  const averages = enrollmentSamples[0].map((_, index) => enrollmentSamples.reduce((sum, sample) => sum + sample[index], 0) / enrollmentSamples.length);
  const nextProfile = { phrase: enrollmentPhrase, intervals: averages, createdAt: new Date().toISOString(), sampleCount: 3 };
  if (!saveProfile(nextProfile)) return;
  enrollmentSamples = [];
  enrollmentPhrase = '';
  renderSampleTrack();
  updateProfileCard();
  showMessage('Rhythm profile saved locally. Switch to Verify to test your signature.', 'success');
  setResult('neutral', 'Profile saved', 'Your three samples have been averaged into a local rhythm profile. Switch to Verify when ready.', '—');
  resetAttempt();
  els.captureSubtitle.textContent = 'Profile created · Switch to Verify when ready';
}

function pushHistory(score, granted) {
  attemptHistory.unshift({ time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), score, granted, mode: comparisonMode === 'normalized' ? 'NORMALIZED' : 'STRICT MS' });
  attemptHistory = attemptHistory.slice(0, 5);
  renderHistory();
}

function verifyAttempt(intervals) {
  // A completed verification is immutable until the user edits or clears the input.
  // This prevents Enter / button clicks from duplicating the same history entry.
  if (attemptSubmitted) {
    showMessage('This attempt has already been submitted. Type or correct a character, or clear the input, to start a new attempt.');
    return;
  }
  attemptSubmitted = true;
  const phrase = typedChars.join('');
  if (!profile) { showMessage('No profile exists. Complete enrollment first.', 'error'); return; }
  if (phrase !== profile.phrase) {
    lastVerification = null;
    setResult('denied', 'Passphrase mismatch', 'The typed phrase does not match the enrolled passphrase.', '0%');
    pushHistory(0, false);
    showMessage('Passphrase mismatch. Access denied.', 'error');
    return;
  }
  if (intervals.length !== profile.intervals.length || !intervals.length) {
    lastVerification = null;
    setResult('denied', 'Incomplete rhythm sample', 'The attempt did not contain the expected number of timing intervals.', '0%');
    pushHistory(0, false);
    showMessage('Timing sample incomplete. Access denied.', 'error');
    return;
  }
  lastVerification = { expected: profile.intervals.slice(), actual: intervals.slice() };
  refreshVerificationScore(true);
}

function refreshVerificationScore(addToHistory) {
  if (!lastVerification) return;
  const tolerance = Number(els.tolerance.value);
  const result = scoreRhythm(lastVerification.expected, lastVerification.actual, tolerance, comparisonMode);
  const granted = result.score >= PASS_THRESHOLD;
  renderCadence(lastVerification.expected, lastVerification.actual);
  setResult(granted ? 'granted' : 'denied', granted ? 'Identity verified' : 'Rhythm not recognized',
    granted ? 'Your passphrase and typing cadence match the enrolled profile.' : `Your timing rhythm scored below the ${PASS_THRESHOLD}% access threshold.`, `${result.score}%`);
  if (addToHistory) pushHistory(result.score, granted);
  else if (attemptHistory.length) {
    attemptHistory[0].score = result.score;
    attemptHistory[0].granted = granted;
    attemptHistory[0].mode = comparisonMode === 'normalized' ? 'NORMALIZED' : 'STRICT MS';
    renderHistory();
  }
  showMessage(granted ? `Verification successful · ${result.score}% rhythm similarity.` : `Verification failed · ${result.score}% similarity; ${PASS_THRESHOLD}% is required.`, granted ? 'success' : 'error');
}

function renderHistory() {
  els.historyCount.textContent = `${attemptHistory.length} / 5`;
  els.historyList.replaceChildren();
  if (!attemptHistory.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'No verification attempts yet. Your activity will appear here.';
    els.historyList.append(empty);
    return;
  }
  attemptHistory.forEach(item => {
    const row = document.createElement('div'); row.className = 'history-row';
    const time = document.createElement('span'); time.className = 'history-time'; time.textContent = item.time;
    const result = document.createElement('span'); result.className = `history-result ${item.granted ? 'pass' : 'fail'}`; result.textContent = item.granted ? '✓ ACCESS GRANTED' : '× ACCESS DENIED';
    const score = document.createElement('span'); score.className = 'history-score'; score.textContent = `${item.score}%`;
    const modeLabel = document.createElement('span'); modeLabel.className = 'history-mode'; modeLabel.textContent = item.mode;
    row.append(time, result, score, modeLabel); els.historyList.append(row);
  });
}

function submitAttempt() {
  const phrase = typedChars.join('');
  if (phrase.length < MIN_CHARS) {
    showMessage(`Please type at least ${MIN_CHARS} characters before submitting.`, 'error');
    els.phraseInput.focus();
    return;
  }
  const intervals = getIntervals(timestamps);
  if (mode === 'enroll') recordEnrollment(intervals);
  else verifyAttempt(intervals);
}

els.captureForm.addEventListener('submit', event => { event.preventDefault(); submitAttempt(); });
els.phraseInput.addEventListener('keydown', event => {
  if (event.repeat) { event.preventDefault(); return; }
  if (event.isComposing || event.key === 'Unidentified') return; // Mobile fallback is handled by beforeinput.
  if (event.key === 'Enter') { event.preventDefault(); submitAttempt(); return; }
  if (event.key === 'Backspace') {
    event.preventDefault();
    if (els.phraseInput.selectionStart !== els.phraseInput.value.length || els.phraseInput.selectionEnd !== els.phraseInput.value.length) {
      moveCaretToEnd();
      return;
    }
    removeLastCharacter();
    return;
  }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    showMessage('Caret movement is disabled so each new character is captured at the end of the passphrase.');
    moveCaretToEnd();
    return;
  }
  if (event.key === 'Delete' || ((event.ctrlKey || event.metaKey) && ['a', 'z', 'y', 'x', 'c', 'v'].includes(event.key.toLowerCase()))) {
    event.preventDefault();
    if (['a', 'x', 'c', 'v', 'z', 'y'].includes(event.key.toLowerCase())) showMessage('Clipboard and edit shortcuts are disabled. Use the on-screen controls.', 'error');
    return;
  }
  if (event.key.length !== 1) return; // Shift, Control, arrows, etc. are not characters.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  if (els.phraseInput.selectionStart !== els.phraseInput.value.length || els.phraseInput.selectionEnd !== els.phraseInput.value.length) {
    moveCaretToEnd();
    showMessage('Your selection was cleared. Type the character again to add it to the captured rhythm.', 'error');
    return;
  }
  recordCharacter(event.key, performance.now());
});

/* Mobile virtual keyboards may not provide a useful KeyboardEvent.key.
   beforeinput is the fallback; multi-character insertion is rejected to
   prevent paste-like input from bypassing per-key timing capture. */
els.phraseInput.addEventListener('beforeinput', event => {
  const type = event.inputType || '';
  if (type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertFromYank') {
    event.preventDefault(); showMessage('Paste is disabled. Please type the passphrase manually.', 'error'); return;
  }
  if (type === 'deleteContentBackward') {
    event.preventDefault(); removeLastCharacter(); return;
  }
  if (type.startsWith('delete') || type === 'historyUndo' || type === 'historyRedo' || type === 'insertReplacementText') {
    event.preventDefault(); showMessage('Use Backspace or Clear Input so rhythm data stays synchronized.', 'error'); return;
  }
  if (type === 'insertText' || type === 'insertCompositionText') {
    event.preventDefault();
    const data = event.data;
    if (typeof data !== 'string' || data.length !== 1) {
      showMessage('Please enter one character at a time; paste and multi-character insertion are disabled.', 'error');
      return;
    }
    if (els.phraseInput.selectionStart !== els.phraseInput.value.length || els.phraseInput.selectionEnd !== els.phraseInput.value.length) {
      moveCaretToEnd();
      showMessage('Your selection was cleared. Enter the character again to capture it.', 'error');
      return;
    }
    recordCharacter(data, performance.now());
  }
});

['paste', 'copy', 'cut'].forEach(type => els.phraseInput.addEventListener(type, event => {
  event.preventDefault();
  showMessage(`${type[0].toUpperCase()}${type.slice(1)} is disabled for this field.`, 'error');
}));
els.phraseInput.addEventListener('drop', event => { event.preventDefault(); showMessage('Drag-and-drop text is disabled. Please type manually.', 'error'); });
els.phraseInput.addEventListener('contextmenu', event => event.preventDefault());
els.phraseInput.addEventListener('focus', moveCaretToEnd);
els.phraseInput.addEventListener('click', moveCaretToEnd);
els.phraseInput.addEventListener('input', () => {
  // Defensive rollback for browser/IME edits not represented by a handled event.
  const expectedValue = typedChars.join('');
  if (els.phraseInput.value !== expectedValue) {
    els.phraseInput.value = expectedValue;
    moveCaretToEnd();
  }
});

els.clearInput.addEventListener('click', () => { resetAttempt(); showMessage('Input and timing data cleared.'); });
els.enrollMode.addEventListener('click', () => setMode('enroll'));
els.verifyMode.addEventListener('click', () => setMode('verify'));
els.tolerance.addEventListener('input', () => {
  const value = Number(els.tolerance.value);
  els.toleranceValue.value = `${value}%`;
  els.toleranceValue.textContent = `${value}%`;
  const min = Number(els.tolerance.min), max = Number(els.tolerance.max);
  const percent = ((value - min) / (max - min)) * 100;
  els.tolerance.style.background = `linear-gradient(to right,var(--cyan) 0%,var(--cyan) ${percent}%,#2a394e ${percent}%,#2a394e 100%)`;
  if (lastVerification) refreshVerificationScore(false);
});

function setComparisonMode(nextMode) {
  comparisonMode = nextMode;
  els.normalizedMode.classList.toggle('active', nextMode === 'normalized');
  els.strictMode.classList.toggle('active', nextMode === 'strict');
  els.normalizedMode.setAttribute('aria-pressed', String(nextMode === 'normalized'));
  els.strictMode.setAttribute('aria-pressed', String(nextMode === 'strict'));
  els.comparisonHelp.textContent = nextMode === 'normalized'
    ? 'Compares relative timing patterns, allowing overall typing speed to vary.'
    : 'Compares raw milliseconds. Your timing must stay close to the enrolled profile.';
  if (lastVerification) refreshVerificationScore(false);
  else renderCadence(lastExpected, lastIntervals);
}
els.normalizedMode.addEventListener('click', () => setComparisonMode('normalized'));
els.strictMode.addEventListener('click', () => setComparisonMode('strict'));

updateProfileCard();
renderHistory();
setMode('enroll');
els.tolerance.dispatchEvent(new Event('input'));
