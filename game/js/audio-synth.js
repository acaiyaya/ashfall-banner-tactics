(function () {
  "use strict";

  const ashfall = globalThis.Ashfall ??= {};
  let audio, master, noise, musicTimer, nextBeat;
  let muted = false;
  const headless = /headless/i.test(globalThis.navigator?.userAgent ?? "");
  let silent = headless;
  let wantsMusic = false;
  let beat = 0;
  const musicVoices = new Set();
  const score = [45, 52, 57, 60, 55, 52, 57, 50, 41, 48, 53, 57, 55, 48, 52, 50,
    48, 55, 60, 64, 62, 55, 60, 52, 43, 50, 55, 59, 57, 50, 53, 52];
  // Oscillator type, start and end pitches, duration, gain, and filtered noise.
  const sounds = {
    select: ["triangle", 460, 680, .09, .13, 0],
    move: ["sine", 132, 71, .12, .13, .12],
    hit: ["triangle", 167, 54, .19, .23, .25],
    miss: ["sine", 700, 250, .16, .09, .16],
    crit: ["sawtooth", 225, 53, .31, .16, .35],
    death: ["triangle", 125, 34, .42, .19, .15],
    heal: ["sine", 495, 740, .30, .15, 0],
    ability: ["triangle", 295, 510, .26, .17, .08],
    endturn: ["triangle", 207, 103, .29, .14, .05],
    horn: ["sawtooth", 192, 196, .38, .12, .05],
    victory: ["triangle", 392, 440, .35, .16, 0],
    defeat: ["sine", 174, 98, .64, .19, .04],
    ui: ["triangle", 300, 395, .07, .095, 0],
  };

  function ensureAudio() {
    if (silent) return;
    try {
      if (!audio) {
        const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!Audio) return;
        audio = new Audio();
        master = audio.createGain();
        master.gain.value = muted ? 0 : .26;
        master.connect(audio.destination);
        noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
        const samples = noise.getChannelData(0);
        for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
      }
      if (audio.state === "suspended") audio.resume().catch(() => {});
      if (wantsMusic && !muted) startMusic();
    } catch {}
  }

  function voice(type, from, to, start, duration, volume, musical = false) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + (musical ? .047 : .012));
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(master);
    oscillator.onended = () => {
      musicVoices.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
    if (musical) musicVoices.add(oscillator);
    oscillator.start(start);
    oscillator.stop(start + duration + .015);
  }

  function texture(start, duration, volume, cutoff) {
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    source.buffer = noise;
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(filter).connect(gain).connect(master);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(start);
    source.stop(start + duration);
  }

  function playSfx(name) {
    if (!audio || silent || muted || !sounds[name]) return;
    try {
      const start = audio.currentTime + .01;
      const [type, from, to, duration, volume, breath] = sounds[name];
      voice(type, from, to, start, duration, volume);
      if (breath) texture(start, duration * .85, breath, name === "miss" ? 2400 : 750);
      if (name === "victory") {
        [494, 587, 784].forEach((note, index) => voice("sine", note, note, start + .13 * (index + 1), .5, .14));
      }
      if (name === "horn") {
        voice("triangle", 98, 98, start, .42, .17);
        voice("sawtooth", 260, 262, start + .24, .51, .11);
        voice("triangle", 131, 131, start + .24, .55, .16);
      }
      if (name === "heal" || name === "ability") voice("sine", to, to * 1.5, start + .06, .25, .085);
    } catch {}
  }

  const frequency = note => 440 * 2 ** ((note - 69) / 12);

  function scheduleMusic() {
    try {
      if (nextBeat < audio.currentTime) nextBeat = audio.currentTime + .025;
      while (nextBeat < audio.currentTime + .3) {
        const note = frequency(score[beat % score.length]);
        voice("sine", note, note, nextBeat, .74, .10, true);
        if (beat % 8 === 0) {
          voice("sine", note / 2, note / 2, nextBeat, 3.18, .082, true);
          voice("triangle", note / 4, note / 4, nextBeat, 2.95, .05, true);
        }
        beat++;
        nextBeat += .40;
      }
    } catch {}
  }

  function startMusic() {
    wantsMusic = true;
    if (silent || !audio || muted || musicTimer !== undefined) return;
    try {
      nextBeat = audio.currentTime + .04;
      scheduleMusic();
      musicTimer = setInterval(scheduleMusic, 110);
    } catch {}
  }

  function stopMusic() {
    wantsMusic = false;
    try {
      clearInterval(musicTimer);
      musicTimer = undefined;
      for (const oscillator of musicVoices) oscillator.stop();
      musicVoices.clear();
    } catch {}
  }

  function setMuted(value) {
    muted = Boolean(value);
    try {
      if (master) master.gain.setTargetAtTime(muted ? 0 : .26, audio.currentTime, .025);
      if (muted) {
        const resume = wantsMusic;
        stopMusic();
        wantsMusic = resume;
      } else if (wantsMusic) startMusic();
    } catch {}
    return muted;
  }

  function setSilent(value) {
    silent = headless || Boolean(value);
    if (silent) stopMusic();
  }

  ashfall.Audio = { ensureAudio, playSfx, startMusic, stopMusic, setMuted, setSilent };
})();
