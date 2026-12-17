/**
 * Villager voices inside the Android app.
 *
 * Android's WebView has no SpeechSynthesis of its own, so the app lends the
 * game the phone's text-to-speech through `window.SofiaApp`
 * (android/java/.../MainActivity.java). The app calls
 * `window.__sofiaSpeechDone(id)` when a line finishes, is cut off, or can't be
 * spoken, so a line's promise always settles.
 */

let lineCount = 0;

export class NativeSpeech {
  /** The app's bridge, or null when this isn't running inside the app. */
  static find() {
    const app = typeof window !== 'undefined' ? window.SofiaApp : null;
    return app && typeof app.speak === 'function' ? new NativeSpeech(app) : null;
  }

  constructor(app) {
    this.app = app;
    this.pending = null;
    window.__sofiaSpeechDone = (id) => {
      if (this.pending?.id === id) this._settle();
    };
  }

  /** Say a line; settles when it has been said (or stopped). */
  say(text, { pitch = 1, rate = 1 } = {}) {
    this.stop();
    const id = `line-${++lineCount}`;
    return new Promise((resolve) => {
      this.pending = { id, resolve };
      this.app.speak(String(text), pitch, rate, id);
    });
  }

  stop() {
    if (!this.pending) return;
    this.app.stopSpeaking();
    this._settle();
  }

  _settle() {
    const { resolve } = this.pending;
    this.pending = null;
    resolve();
  }
}
