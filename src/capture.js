/**
 * capture.js — what happens after the user types or says something, shared by
 * the popup, side panel and board:
 *
 *   const done = await captureText(text, { settings, toast, voice, onChange });
 *   if (done) clear the input
 *
 *   new tasks   → "Added: Write reel script · 🔔 5:50 AM" (one line per task)
 *   a command   → runs it, "Snoozed: Gym · 🔔 6:30 PM · Undo"
 *   unclear     → "Which task?" with up to 3 buttons (never guesses)
 *
 * A short confirmation sound plays after a successful voice add/command
 * (Settings → Confirmation sound).
 */

import * as store from "./storage.js";
import * as actions from "./tasks.js";
import { addedMessage, runCommand, chooserPrompt } from "./commands.js";
import { whenLabel } from "./format.js";
import { playTone } from "./sounds.js";

function confirmSound(settings) {
  if (settings.confirmSound === false) return;
  playTone("confirm", settings.soundVolume ?? 70).catch(() => {}); // never block on audio
}

async function runWithUndo(command, { settings, toast, voice, onChange }) {
  try {
    const { message, undo } = await runCommand(command, settings);
    toast.show(message, {
      action: "Undo",
      onAction: async () => {
        await undo();
        onChange?.();
      },
    });
    onChange?.();
    if (voice) confirmSound(settings);
  } catch (err) {
    toast.show(err.message, { type: "error" });
  }
}

/** "Which task?" with up to 3 candidates; none → say so (nothing is changed). */
async function showChooser(result, ctx) {
  const tasks = await store.getTasks();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const candidates = result.candidates.map((id) => byId.get(id)).filter(Boolean);
  if (!candidates.length) {
    ctx.toast.show("Which task? I couldn't find a match. Try the task's name as it appears in your list.", { type: "error" });
    return;
  }
  ctx.toast.show(chooserPrompt(result.action), {
    action: "Cancel",
    onAction: () => {},
    choices: candidates.map((t) => {
      const when = whenLabel(t, ctx.settings);
      return {
        label: when ? `${t.title} · ${when}` : t.title,
        onChoose: () => runWithUndo({ ...result, taskId: t.id }, ctx),
      };
    }),
  });
}

/**
 * Handle typed/spoken text. Returns true when the input was used (clear the
 * text box), false when it should stay for another try.
 * Throws only if saving failed.
 */
export async function captureText(text, { settings, toast, voice = false, onChange } = {}) {
  const ctx = { settings, toast, voice, onChange };
  const result = await actions.handleInput(text, settings);

  if (result.kind === "add") {
    if (!result.tasks.length) return false;
    onChange?.();
    if (result.error) toast.show(`${result.error.message} Saved as a plain task.`, { type: "error" });
    else {
      toast.show(addedMessage(result.tasks, settings), { duration: 6000 });
      if (voice) confirmSound(settings);
    }
    return true;
  }
  if (result.kind === "error") {
    toast.show(result.message, { type: "error" });
    return false;
  }
  if (result.kind === "choose") {
    await showChooser(result, ctx);
    return true;
  }
  await runWithUndo(result, ctx);
  return true;
}
