// The frame-form replay with trusted input off: clicks, keys and text are made by
// the page runtime inside each frame, the way Firefox (which has no DevTools
// protocol) always works. This runs in Chrome; it proves the routing, not Firefox.
import { frameForm } from './frame-form.mjs';

export default frameForm({ name: 'frame-form-synthetic', trusted: false });
