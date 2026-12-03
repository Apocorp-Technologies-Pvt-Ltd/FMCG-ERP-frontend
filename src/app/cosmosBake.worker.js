// app/cosmosBake.worker.js — a background painter for the space wallpaper: gets { name, size, face }, paints that face
// (cosmosBake.js) and hands the pixels back without copying them.
import { bakeFaceNow } from './cosmosBake'

self.onmessage = (e) => {
  const { name, size, face } = e.data
  const { data, extra } = bakeFaceNow(name, size, face)
  self.postMessage({ data, extra }, extra ? [data.buffer, extra.buffer] : [data.buffer])
}
