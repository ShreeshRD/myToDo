import { DAY_FREE_MINUTES } from './constants';

/**
 * Formats a repeat type from backend format to display format
 * @param {string} repeatType - The repeat type in UPPER_SNAKE_CASE format
 * @returns {string} The formatted repeat type
 */
export const formatRepeatType = (repeatType) => {
  return repeatType
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

/**
 * Processes custom repeat value into weekday selection state
 * @param {number} repeatVal - Binary representation of selected weekdays
 * @param {Array} currentDays - Current weekday configuration
 * @returns {Array} Updated weekday configuration with checked states
 */
export const processCustomRepeat = (repeatVal, currentDays) => {
  const binaryString = repeatVal.toString(2).padStart(7, '0');
  const updatedDays = currentDays.map((day, index) => ({
    ...day,
    checked: binaryString[index] === '1'
  }));
  return updatedDays;
};

/**
 * Converts priority selection to numeric value
 * @param {string} selectedPriority - Priority string (e.g., 'P1', 'Priority')
 * @param {Object} priorityMap - Mapping of priority strings to values
 * @returns {number} Priority value
 */
export const getPriorityValue = (selectedPriority, priorityMap) => {
  return priorityMap[selectedPriority] || 0;
};

/**
 * Converts repeat type selection to backend format
 * @param {string} repeatType - Display format repeat type
 * @param {Object} repeatMap - Mapping of display names to backend values
 * @returns {string} Backend repeat type value
 */
export const getRepeatTypeValue = (repeatType, repeatMap) => {
  return repeatMap[repeatType] || 'NONE';
};

/**
 * Calculates repeat duration based on type and inputs
 * @param {string} repeatTypeValue - Backend repeat type value
 * @param {string} repeatDuration - User input duration
 * @param {number} repeatCustom - Binary weekday selection for SPECIFIC_WEEKDAYS
 * @returns {number} Repeat duration value
 */
export const getRepeatDuration = (repeatTypeValue, repeatDuration, repeatCustom) => {
  if (repeatTypeValue === 'NONE') return 0;
  if (repeatTypeValue === 'SPECIFIC_WEEKDAYS') return repeatCustom;
  return repeatDuration === '' ? 1 : parseInt(repeatDuration, 10);
};

/**
 * Effective estimate for a task in minutes: the explicit estimate when set,
 * otherwise tracked time (timeTaken is milliseconds on the wire).
 * @param {Object} task - Task with optional estimatedMinutes / timeTaken
 * @returns {number|null} Minutes, or null when the task is not estimated
 */
export const effectiveEstimateMinutes = (task) => {
  if (!task) return null;
  const explicit = Number(task.estimatedMinutes);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  const ms = Number(task.timeTaken);
  if (Number.isFinite(ms) && ms > 0) {
    return Math.ceil(ms / 60000);
  }
  return null;
};

/**
 * Formats minutes for compact display (e.g. "1h 20m", "45m", "1h").
 * @param {number} n - Minutes
 * @returns {string} Formatted duration
 */
export const formatMinutes = (n) => {
  const total = Number(n);
  if (!Number.isFinite(total) || total <= 0) return '0m';
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
};

/**
 * Segment math for a day's capacity bar. Only tasks with an effective
 * estimate contribute; everything else is ignored.
 * @param {Array<Object>} tasks - Tasks for one day
 * @returns {{
 *   free: number, pending: number, done: number, total: number, scale: number,
 *   pctFree: number, pctPending: number, pctDone: number
 * }|null} Segment minutes + percent widths, or null when the day has no
 *   estimated tasks (caller should hide the bar)
 */
export const dayCapacitySegments = (tasks) => {
  let pending = 0;
  let done = 0;
  let counted = 0;
  for (const t of tasks || []) {
    const m = effectiveEstimateMinutes(t);
    if (m == null) continue;
    counted += 1;
    if (t.complete) done += m;
    else pending += m;
  }
  if (counted === 0) return null;
  const total = pending + done;
  // Overflow: scale grows past the free budget so green hits 0 while the
  // pending/done segments keep their real minute proportions.
  const scale = Math.max(DAY_FREE_MINUTES, total);
  const free = Math.max(0, DAY_FREE_MINUTES - total);
  return {
    free,
    pending,
    done,
    total,
    scale,
    pctFree: (free / scale) * 100,
    pctPending: (pending / scale) * 100,
    pctDone: (done / scale) * 100,
  };
};
