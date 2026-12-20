# CadenceLock (Lite) — Keystroke Rhythm Authenticator

A client-side behavioural-biometric demonstration that checks both a passphrase and the timing pattern between accepted characters. It is built with **Vanilla HTML, CSS and JavaScript** only. It uses no UI framework, chart library, physics library, or external font request.

## Run locally

1. Download or clone this repository.
2. Open `index.html` in a modern browser, or serve this folder with a local static server.
3. In **Enroll**, type a passphrase containing 4–32 characters and choose **Record Sample**.
4. Repeat the exact same phrase two more times, typing naturally each time.
5. Switch to **Verify**, type the same phrase, and submit. Try both comparison modes and different tolerance values.

The browser stores the profile under `cadencelock.profile.v1` in `localStorage`. The profile is available only in the same browser and origin. Clearing site data removes it. Enrollment completion displays the neutral **Profile saved** state; it is not reported as an access-granted authentication event.

## Features

- Three-sample enrollment and averaged inter-key interval profile.
- High-resolution timestamps captured with `performance.now()`.
- `event.repeat` suppression, Backspace synchronization, paste/copy/cut/drop blocking, and guarded delete/undo shortcuts.
- Mobile virtual-keyboard fallback through the `beforeinput` event when `KeyboardEvent.key` is unavailable.
- Configurable tolerance that affects scoring in **both** comparison modes and recalculates the most recent verification result while its attempt data remains available.
- Normalized Rhythm Mode and Strict Millisecond Mode.
- Expected-versus-actual cadence bars using the correct units for the selected mode.
- Accessible form labelling, keyboard-operable controls, live status announcements, numeric similarity feedback, and the last five verification attempts.
- Responsive layout with a local font stack using Inter when available and system font fallbacks; no external font download is required.

## Input and timestamp handling

The main keyboard handler is the `keydown` listener on `#phraseInput` in `script.js`:

- `event.repeat` is prevented and ignored, so holding a key does not add repeated characters.
- Modifier keys such as Shift do not have a one-character `event.key` and are ignored. When Shift is held with a letter, the resulting character (for example, `A`) is captured once.
- Every accepted character is appended to `typedChars`, and its `performance.now()` timestamp is appended to `timestamps` in the same function, `recordCharacter()`.
- Backspace removes the final character and timestamp together in `removeLastCharacter()`.
- Paste, copy, cut, drag/drop, deletion shortcuts, and browser undo/redo are blocked. Mobile keyboards that report `Unidentified` can be captured through the `beforeinput` fallback. Multi-character insertions are rejected so pasted text cannot masquerade as individual keystrokes.
- Arrow keys, Home and End are prevented so the caret cannot move away from the end and silently discard the next character. The caret is also restored to the end after focus/click. A defensive `input` listener restores the tracked text if an unhandled browser edit changes the visible value.
- Starting a new character entry or Backspace correction clears `lastVerification`, resets the submission lock, and changes the result panel to an in-progress state. This prevents a later slider or comparison-mode change from repainting an older result over the live attempt. After `verifyAttempt()` runs, `attemptSubmitted` prevents Enter or another Verify click from scoring the same unchanged input again.After `verifyAttempt()` runs, `attemptSubmitted` prevents Enter or another Verify click from scoring the same unchanged input again. A new character, Backspace correction, or Clear Input resets the lock so the user can make a fresh attempt. Changing the comparison mode does not reset the submission lock; instead, it recalculates the most recent verification result using the selected mode and updates the corresponding history entry. If a mouse drag leaves a selection/caret away from the end, the next character is not silently accepted: the caret is restored and a message asks the user to type that character again.

**Correction timing policy:** after Backspace, the timestamp for the removed character is also removed. The next accepted character's interval is measured from the last remaining character. Therefore, the pause spent correcting a typo is included in that next interval. This is deliberate and keeps the timestamp array aligned one-to-one with the current text.

## Similarity algorithm

Enrollment captures three interval arrays. For each adjacent character pair, the profile stores the arithmetic mean of that interval across the three samples.

`scoreRhythm(expectedRaw, actualRaw, tolerancePercent, selectedMode)` compares the saved and current intervals:

1. In **Strict Millisecond** mode, it compares the raw millisecond gaps.
2. In **Normalized Rhythm** mode, it divides each interval array by its own mean. This compares relative timing shape and reduces the effect of typing the whole phrase faster or slower.
3. For each gap, the allowed deviation is `abs(expectedGap) * tolerance / 100`. The per-gap score is `max(0, 1 - abs(actualGap - expectedGap) / allowedDeviation)`, with a small numerical floor in normalized mode and a 1 ms floor in strict mode.
4. The final similarity is the arithmetic mean of all per-gap scores, multiplied by 100 and rounded to the nearest integer. Access is granted at **75% or higher**.

A higher tolerance makes the denominator larger and is therefore more forgiving. A lower tolerance is stricter. The tolerance slider is wired to `refreshVerificationScore(false)`, so changing it also recalculates the most recent verification result instead of only changing the displayed number.

### Worked scoring example (Strict Millisecond Mode)

If the saved gap is **200 ms**, the actual gap is **300 ms**, and tolerance is **50%**, the allowed deviation is `200 × 0.50 = 100 ms`. The difference is 100 ms, so the per-gap score is `max(0, 1 - 100/100) = 0%`. At 100% tolerance, the allowed deviation is 200 ms, so the score becomes `1 - 100/200 = 50%`. At 25% tolerance, the allowed deviation is 50 ms, so the score is clamped to 0%.

In Normalized Rhythm Mode, the same raw 200 ms and 300 ms values are normalized along with the other intervals in their respective attempts. Their normalized score therefore depends on the other gaps; it is not valid to assign an exact normalized score from one raw interval alone.

## README Question 01

**If I type 5 letters, hit Backspace twice, and then hold Shift for a capital letter, how does the keydown handler keep the timestamps synced with the actual text? Show where you handle that in your code.**

The `keydown` listener ignores held-key repeats using `if (event.repeat)`. For Backspace, it prevents the browser's default edit and calls `removeLastCharacter()`, which performs `typedChars.pop()` and `timestamps.pop()` together before rebuilding the input value. Shift itself is ignored because it is a modifier key, not a one-character value. When Shift is held with a letter, `event.key` contains the resulting character (such as `A`), which `recordCharacter()` appends with one `performance.now()` timestamp. See the `keydown` listener, `removeLastCharacter()`, and `recordCharacter()` in `script.js`.

After two Backspaces, the next interval is measured from the last character that remains. The pause spent correcting the text is included in that interval by design.

## README Question 02

**Open your scoring function. If the saved gap between two keys is 200 ms and I type it in 300 ms, what exact score does your code give me, and what changes when I drag the tolerance slider?**

In Strict Millisecond Mode at the default 50% tolerance, the allowed deviation is 100 ms. The actual difference is 100 ms, so that gap receives **0%**. At 100% tolerance, the allowed deviation is 200 ms and the gap receives **50%**. At 25% tolerance, the allowed deviation is 50 ms and the score remains **0%**. If the attempt has multiple gaps, the final score is the average of all gap scores.

In Normalized Rhythm Mode, both interval arrays are divided by their own mean first. Therefore, the exact normalized score depends on the complete rhythm pattern, not just the one raw gap. In both modes, moving the slider changes the allowed deviation and recalculates the latest verification result.

## Main functions

- `getIntervals(timestamps)`: converts timestamp values into inter-key gaps.
- `recordCharacter(character)`: adds one character and one high-resolution timestamp together.
- `removeLastCharacter()`: removes the final character and timestamp together.
- `scoreRhythm(...)`: calculates deterministic per-gap and overall similarity.
- `recordEnrollment(...)`: averages the three samples and persists the profile.
- `verifyAttempt(...)`: validates the phrase and passes the timing arrays to the scorer; an `attemptSubmitted` guard prevents duplicate submissions until the input changes or is cleared.
- `renderCadence(...)`: builds expected/actual bars directly with DOM elements and CSS.
- `refreshVerificationScore(...)`: updates the current result when tolerance or comparison mode changes.

## Test checklist before submission

- [ ] Enroll the same passphrase three times and confirm the profile persists after refresh.
- [ ] Verify with the correct phrase and then with an incorrect phrase.
- [ ] Compare Strict and Normalized modes.
- [ ] Change tolerance after a verification and confirm the score/status updates in both modes.
- [ ] Type several characters, press Backspace twice, then use Shift for a capital letter; confirm the text and cadence remain aligned.
- [ ] Confirm held keys do not generate repeated characters.
- [ ] Confirm paste, copy, cut, drop, Delete, and undo do not modify the tracked text.
- [ ] Test with a mobile virtual keyboard; behaviour varies by browser and input method.
- [ ] After a completed verification, press Enter and click Verify again without editing; confirm no duplicate history row is added. Then type/correct a character or clear the field and confirm a new attempt can be submitted.
- [ ] After a completed verification, begin typing a new attempt and change tolerance/mode; confirm the old result and history row do not overwrite the live attempt.
- [ ] Confirm Arrow, Home and End keys cannot move the caret or cause a character to be dropped.
- [ ] Check desktop and mobile layouts and inspect the browser console for errors.

## Screenshots 

Add real screenshots or a short screen recording before submitting. Create a `screenshots/` folder and add images such as:

1. `screenshots/Enroll.png` — enrollment progress at sample 2 of 3.
   ![Enroll](screenshots/Enroll.png)

2. `screenshots/Cadence1.png` & `screenshots/Cadence2.png` — expected and actual cadence bars.
   ![Cadence 1](screenshots/Cadence1.png)
   ![Cadence 2](screenshots/Cadence2.png)

3. `screenshots/Verification1.png` & `screenshots/Verification2.png` — successful and denied verification results.
   ![Verification 1](screenshots/Verification1.png)
   ![Verification 2](screenshots/Verification2.png)

## Live Demo
The site is deployed via GitHub Pages and can be viewed live here: https://antara36.github.io/CadenceLock-Lite-Keystroke-Rhythm-Authenticator/
- Deploying Your Own Copy
1. Fork or clone this repository.
2. Go to Settings → Pages in your GitHub repository.
3. Under Branch, select main and / (root), then click Save.

## Security disclaimer

This is an educational prototype, not production-grade authentication. A passphrase and rhythm profile stored in `localStorage` can be inspected or modified by the browser user. Do not use it to protect real accounts or sensitive data.
