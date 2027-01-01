// Finds hands off the main thread, so the scene keeps drawing while the model runs.
// A plain file rather than a bundled one: the library loads its wasm with importScripts, which only a classic worker has.
// vision_bundle.js is @mediapipe/tasks-vision 0.10.17's vision_bundle.cjs, copied under a name that is served as JavaScript.
var module = { exports: {} }
var exports = module.exports
importScripts('/mediapipe/vision_bundle.js')

let detector

onmessage = async ({ data }) => {
  if (data.frame) {
    const start = performance.now()
    const { landmarks, worldLandmarks } = detector.detectForVideo(data.frame, start)
    data.frame.close()
    postMessage({ landmarks, worldLandmarks, ms: performance.now() - start })
    return
  }
  try {
    detector = await module.exports.HandLandmarker.createFromOptions(data.wasm, {
      // on the CPU on purpose: the scene already fills an integrated GPU, and sharing it held every reading back by two to five times longer
      baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 2,
    })
    postMessage({ ready: true })
  } catch (error) {
    postMessage({ error: String(error) })
  }
}
