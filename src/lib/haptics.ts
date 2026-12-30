/**
 * Lightweight tactile haptic feedback helper for supported mobile devices.
 * Gracefully no-ops on desktop browsers or devices without Vibration API.
 */
export const haptics = {
  selection() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore browser autoplay/vibration policies
      }
    }
  },
  impact() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(18);
      } catch {
        // Ignore browser autoplay/vibration policies
      }
    }
  },
  success() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([12, 32, 14]);
      } catch {
        // Ignore browser autoplay/vibration policies
      }
    }
  },
};
