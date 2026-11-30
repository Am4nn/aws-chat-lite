let context: AudioContext | undefined;

/**
 * A nib scratching across paper for `seconds`: band-passed noise pulsed into short strokes. Returns a stop function.
 * Sound is a garnish, so a browser that blocks or lacks audio gets silence instead of an error.
 */
export function penScratch(seconds: number): () => void {
  try {
    context ??= new AudioContext();
    const rate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.ceil(rate * seconds), rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const stroke = Math.sin((i / rate) * Math.PI * 6.5) ** 2;
      samples[i] = (Math.random() * 2 - 1) * stroke;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 3400;
    band.Q.value = 0.8;
    const gain = context.createGain();
    gain.gain.value = 0.045;
    source.connect(band).connect(gain).connect(context.destination);
    source.start();
    return () => source.stop();
  } catch {
    return () => {};
  }
}
