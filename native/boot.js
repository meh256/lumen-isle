// Lumen Isle packaged as a native app (webxr-to-native). There is no HTML title screen with an Enter button,
// so start VR as soon as the game is ready, and go straight back in if the session ever ends.
function tick() {
  const enter = globalThis.__lumenEnterVR, xr = globalThis.__lumen?.renderer?.xr;
  if (typeof enter === 'function' && xr && !xr.isPresenting) Promise.resolve().then(enter).catch(() => {});
}
setInterval(tick, 1500);
