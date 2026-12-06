/**
 * commands.js — run a voice/text command on an existing task, with Undo,
 * and the one-line toast texts. DOM-free.
 *
 *   const { message, undo } = await runCommand(command, settings);
 *   addedMessage(tasks, settings)   // "Added: Write reel script · 🔔 5:50 AM" (one line per task)
 *
 * `command` is a checked parser.validateCommand result:
 *   { action: "snooze", taskId, at } | { action: "reschedule", taskId, date?, time? }
 *   { action: "complete", taskId }   | { action: "delete", taskId }
 */

import * as store from "./storage.js";
import * as actions from "./tasks.js";
import { nextReminderAt, taskTimestamp } from "./reminders.js";
import { moment } from "./time.js";
import { friendlyDate } from "./format.js";

/** " · 🔔 5:50 AM" while the task's reminder is still to ring, else "". */
function bellText(task, settings) {
  const at = nextReminderAt(task, settings);
  return at === null ? "" : ` · 🔔 ${moment(at, settings)}`;
}

/** Toast text after adding: one line per task, with its reminder time. */
export function addedMessage(tasks, settings) {
  return tasks.map((t) => `Added: ${t.title}${bellText(t, settings)}`).join("\n");
}

/** "Tomorrow 4:00 PM", "4:00 PM" (today), or "Tomorrow" when there's no time. */
function whenText(task, settings) {
  const at = taskTimestamp(task);
  if (at !== null) return moment(at, settings);
  return task.date ? friendlyDate(task.date) : "no date";
}

const ACTION_VERB = { snooze: "Snooze", reschedule: "Move", complete: "Mark done", delete: "Delete" };

/** Short label for a chooser: "Which task to snooze?" */
export function chooserPrompt(action) {
  return `Which task? (${ACTION_VERB[action] || "Command"})`;
}

/**
 * Run a command. Returns { message, undo } — undo() reverses it — or throws
 * if the task has gone (deleted, or already done for snooze).
 */
export async function runCommand(command, settings) {
  const task = (await store.getTasks()).find((t) => t.id === command.taskId);
  if (!task) throw new Error("That task no longer exists.");

  switch (command.action) {
    case "snooze": {
      const before = { remind: task.remind, remindedAt: task.remindedAt ?? null };
      const updated = await actions.snoozeReminder(task.id, command.at);
      if (!updated) throw new Error(`Couldn't snooze “${task.title}”.`);
      return {
        message: `Snoozed: ${task.title} · 🔔 ${moment(command.at, settings)}`,
        undo: () => actions.editTask(task.id, before),
      };
    }
    case "reschedule": {
      const before = { date: task.date, time: task.time, remindedAt: task.remindedAt ?? null };
      const patch = { remindedAt: null };
      if (command.date) patch.date = command.date;
      if (command.time) patch.time = command.time;
      const updated = await actions.editTask(task.id, patch);
      if (!updated) throw new Error(`Couldn't move “${task.title}”.`);
      return {
        message: `Moved: ${task.title} → ${whenText(updated, settings)}${bellText(updated, settings)}`,
        undo: () => actions.editTask(task.id, before),
      };
    }
    case "complete": {
      const previous = task.status;
      await actions.setTaskStatus(task.id, "done");
      return { message: `Done: ${task.title} ✓`, undo: () => actions.setTaskStatus(task.id, previous) };
    }
    case "delete": {
      const removed = await actions.removeTasks([task.id]);
      return { message: `Deleted: ${task.title}`, undo: () => actions.restoreTasks(removed) };
    }
    default:
      throw new Error("Sorry, I didn't understand that command.");
  }
}
