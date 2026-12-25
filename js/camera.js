export async function openCamera(videoEl, facingMode = 'environment') {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('KAMERA_DESTEKLENMIYOR');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 1920 },
      height: { ideal: 1080 }
    },
    audio: false
  });
  videoEl.srcObject = stream;
  await videoEl.play();
  return stream;
}

// Fener kontrolü
export async function toggleTorch(stream, on) {
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  if (!caps.torch) {
    throw new Error('FENER_DESTEKLENMIYOR');
  }
  await track.applyConstraints({ advanced: [{ torch: on }] });
}