// Video export for Animation. No dependencies.
//
// Preferred path: WebCodecs H.264 (+ AAC audio) encoders and a small built-in MP4 writer.
// Frame-exact, faster than real time, and MP4 plays everywhere (Windows, phones, YouTube, editors).
// Fallback: MediaRecorder WebM, recorded in real time, for browsers that can't make MP4.
//
//   const { blob, ext, audio } = await exportVideo({
//     width, height, fps, frameCount, bitrate,
//     audio,                 // optional AudioBuffer: the finished sound mix for the whole video
//     drawFrame(ctx, i), onProgress(fraction),
//     prefer });             // optional: 'mp4' or 'webm' (default: MP4 when the browser can)
(function (global) {
  'use strict';

  const H264_CODECS = ['avc1.640033', 'avc1.4d0033', 'avc1.420033', 'avc1.42002a', 'avc1.42001f'];
  const AUDIO_BITRATE = 192000;

  async function pickH264(cfg) {
    if (typeof VideoEncoder === 'undefined') return null;
    for (const codec of H264_CODECS) {
      try {
        const c = { ...cfg, codec };
        const res = await VideoEncoder.isConfigSupported(c);
        if (res.supported) return res.config || c;
      } catch (e) { /* try the next profile */ }
    }
    return null;
  }
  const evenUp = n => n + (n & 1);
  // The sizes to try for an MP4: the one asked for, then smaller ones, because some phones can't
  // encode big pictures. Smaller sizes are multiples of 16, which every encoder takes.
  function mp4Sizes(width, height) {
    const list = [[evenUp(width), evenUp(height)]];
    for (const longest of [1920, 1280, 960, 640]) {
      const k = longest / Math.max(width, height);
      if (k < 1) list.push([width, height].map(n => Math.max(16, Math.round(n * k / 16) * 16)));
    }
    return list;
  }
  const h264Config = (w, h, bitrate, fps) => ({ width: w, height: h, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality' });
  // The first size this device says it can encode: { w, h, vcfg }, or null
  async function firstMp4Size(width, height, bitrate, fps, after = -1) {
    const list = mp4Sizes(width, height);
    for (let i = after + 1; i < list.length; i++) {
      const [w, h] = list[i], vcfg = await pickH264(h264Config(w, h, Math.round(bitrate * Math.min(1, w * h / (width * height))), fps));
      if (vcfg) return { i, w, h, vcfg };
    }
    return null;
  }
  const canAac = async () => !!(await pickAac(48000, 2)) || !!global.nativeAac; // the Android app brings its own sound encoder

  async function pickAac(sampleRate, numberOfChannels) {
    if (typeof AudioEncoder === 'undefined') return null;
    const cfg = { codec: 'mp4a.40.2', sampleRate, numberOfChannels, bitrate: AUDIO_BITRATE };
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      return res.supported ? cfg : null;
    } catch (e) { return null; }
  }

  function webmMime(withAudio) {
    if (typeof MediaRecorder === 'undefined') return null;
    const list = withAudio
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    return list.find(m => MediaRecorder.isTypeSupported(m)) || null;
  }

  // What this browser will produce: { kind, width, height }. kind: 'mp4', 'webm', 'mp4-silent' (MP4 but
  // sound can't be added) or null. The size is smaller than asked when the device can't make a bigger MP4.
  async function videoSupport(width, height, fps, withAudio, prefer) {
    const v = prefer === 'webm' ? null : await firstMp4Size(width, height, 2e6, fps);
    const size = v ? { width: v.w, height: v.h } : { width: evenUp(width), height: evenUp(height) };
    if (v && (!withAudio || await canAac())) return { kind: 'mp4', ...size };
    if (prefer !== 'mp4' && webmMime(withAudio)) return { kind: 'webm', width: evenUp(width), height: evenUp(height) };
    return { kind: v ? 'mp4-silent' : null, ...size };
  }

  const tick = () => new Promise(r => setTimeout(r, 0));
  const copyBytes = d => new Uint8Array(ArrayBuffer.isView(d)
    ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));

  // Tries the best way first and falls back when an encoder says no or breaks off half way:
  // MP4 at the size asked for, MP4 at smaller sizes, then WebM.
  // Resolves to { blob, ext, audio, width, height }.
  async function exportVideo(opts) {
    const width = evenUp(opts.width), height = evenUp(opts.height); // H.264 needs even dimensions
    const audio = opts.audio || null, prefer = opts.prefer;
    const progress = opts.onProgress || (() => {});
    const stage = (w, h) => {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      let full = null; // a smaller video: each frame is drawn in full, then shrunk
      if (w !== width || h !== height) { full = document.createElement('canvas'); full.width = width; full.height = height; }
      const fctx = full && full.getContext('2d');
      const draw = i => {
        const c = fctx || ctx;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        opts.drawFrame(c, i);
        if (full) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(full, 0, 0, w, h); }
      };
      return { canvas, draw };
    };
    let failure = null;

    if (prefer !== 'webm') {
      let sound = null;
      if (audio) {
        try { sound = await encodeSound(audio); } catch (e) { failure = e; console.warn('AAC sound failed:', e && e.message); }
      }
      // without the sound, a WebM with sound is better than a silent MP4 (unless MP4 was asked for)
      if (!audio || sound || prefer === 'mp4' || !webmMime(true)) {
        let v = await firstMp4Size(width, height, opts.bitrate, opts.fps);
        while (v) {
          const { canvas, draw } = stage(v.w, v.h);
          try {
            return { blob: await encodeMp4(v.vcfg, sound, opts, draw, canvas, progress), ext: 'mp4', audio: !!sound, width: v.w, height: v.h };
          } catch (e) {
            if (e && e.cancelled) throw e; // the user stopped it: no other way is tried
            failure = e;
            console.warn(`MP4 at ${v.w}x${v.h} failed:`, e && e.message);
            v = await firstMp4Size(width, height, opts.bitrate, opts.fps, v.i);
          }
        }
      }
      if (prefer === 'mp4') throw new Error('This device cannot make this MP4 video. Choose Automatic or WebM, or a smaller size.' + (failure ? ` (${failure.message})` : ''));
    }
    const mime = webmMime(!!audio);
    if (mime) {
      const { canvas, draw } = stage(width, height);
      return { blob: await recordWebm(mime, opts, audio, draw, canvas, progress), ext: 'webm', audio: !!audio, width, height };
    }
    if (prefer === 'webm') throw new Error('This browser cannot make WebM video. Choose MP4 or Automatic.');
    throw new Error(failure ? `The video could not be made: ${failure.message}` : 'This browser cannot record video. Try a recent Chrome, Edge or Firefox.');
  }

  // The sound as AAC: the browser's encoder, or the Android app's own when the browser has none or it fails
  async function encodeSound(buf) {
    const cfg = await pickAac(buf.sampleRate, buf.numberOfChannels);
    if (cfg) {
      try { return await encodeAac(cfg, buf); } catch (e) { if (!global.nativeAac) throw e; }
    }
    if (!global.nativeAac) return null;
    const a = await global.nativeAac(buf, AUDIO_BITRATE);
    if (!a || !a.samples.length) return null;
    return { samples: a.samples, asc: a.asc || makeAsc(buf.sampleRate, buf.numberOfChannels), sampleRate: buf.sampleRate, channels: buf.numberOfChannels, bitrate: AUDIO_BITRATE };
  }
  // An encoder that stops answering (it happens on phones when the app was in the background) counts as failed
  const STALL_MS = 20000;
  function patient(p, what) {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} stopped answering`)), STALL_MS * 3); })]).finally(() => clearTimeout(t));
  }

  // ---------- MP4 via WebCodecs ----------
  async function encodeMp4(vcfg, audio, opts, draw, canvas, progress) {
    const { fps, frameCount } = opts;
    const samples = []; // { data: Uint8Array, key: boolean }
    let avcC = null, colorSpace = null, failure = null;

    const encoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !avcC) {
          avcC = copyBytes(meta.decoderConfig.description);
          colorSpace = meta.decoderConfig.colorSpace || null;
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, key: chunk.type === 'key' });
      },
      error(e) { failure = e; },
    });
    encoder.configure(vcfg);

    const frameUs = 1e6 / fps;
    const keyEvery = Math.max(1, Math.round(fps * 2));
    try {
    for (let i = 0; i < frameCount; i++) {
      if (failure) break;
      draw(i);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) });
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      for (let t0 = performance.now(), n = samples.length; encoder.encodeQueueSize > 8 && !failure;) {
        await tick();
        if (samples.length !== n) { n = samples.length; t0 = performance.now(); }
        else if (performance.now() - t0 > STALL_MS) failure = new Error('The video encoder stopped answering');
      }
      if (i % 5 === 0) { progress(i / frameCount); await tick(); }
    }
    } catch (e) { if (encoder.state !== 'closed') encoder.close(); throw e; }
    if (!failure) await patient(encoder.flush(), 'The video encoder').catch(e => { failure = failure || e; });
    if (encoder.state !== 'closed') encoder.close();
    if (failure) throw failure;
    if (samples.length !== frameCount) throw new Error(`The video encoder gave ${samples.length} of ${frameCount} frames`);
    if (!avcC) throw new Error('The video encoder did not return its settings (avcC).');

    const video = { samples, avcC, colorSpace, width: canvas.width, height: canvas.height, fps };
    progress(1);
    return buildMp4(video, audio);
  }

  async function encodeAac(cfg, buf) {
    const sr = buf.sampleRate, ch = buf.numberOfChannels, len = buf.length;
    const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
    const samples = [];
    let asc = null, failure = null;
    const enc = new AudioEncoder({
      output(chunk, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !asc) {
          asc = copyBytes(meta.decoderConfig.description);
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data });
      },
      error(e) { failure = e; },
    });
    enc.configure(cfg);
    const STEP = 4096;
    for (let off = 0; off < len && !failure; off += STEP) {
      const n = Math.min(STEP, len - off);
      const data = new Float32Array(n * ch);
      for (let c = 0; c < ch; c++) data.set(chans[c].subarray(off, off + n), c * n);
      const ad = new AudioData({
        format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch,
        timestamp: Math.round(off / sr * 1e6), data,
      });
      enc.encode(ad);
      ad.close();
      while (enc.encodeQueueSize > 16 && !failure) await tick();
    }
    if (!failure) await patient(enc.flush(), 'The sound encoder').catch(e => { failure = failure || e; });
    if (enc.state !== 'closed') enc.close();
    if (failure) throw failure;
    return { samples, asc: asc || makeAsc(sr, ch), sampleRate: sr, channels: ch, bitrate: cfg.bitrate };
  }

  // AAC-LC AudioSpecificConfig, used if the encoder does not hand one back.
  function makeAsc(sampleRate, channels) {
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    const idx = Math.max(0, rates.indexOf(sampleRate));
    const v = (2 << 11) | (idx << 7) | (channels << 3);
    return new Uint8Array([v >> 8, v & 255]);
  }

  // ISO/IEC 23091-2 code points for the colour info the encoder used. Without them, players
  // guess (often BT.601 for small videos) and colours come out shifted.
  const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
  // sRGB is written as BT.709 (1): nearly the same curve, and every player understands it.
  const TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 1, pq: 16, hlg: 18 };
  const MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };

  // ---------- MP4 writer: H.264 track + optional AAC track, one chunk each ----------
  function buildMp4(video, audio) {
    const u8 = a => new Uint8Array(a);
    const u16 = v => u8([(v >> 8) & 255, v & 255]);
    const u32 = v => u8([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
    const str = s => u8([...s].map(c => c.charCodeAt(0)));
    const zeros = n => new Uint8Array(n);
    const cat = arrs => {
      const len = arrs.reduce((n, a) => n + a.length, 0);
      const out = new Uint8Array(len);
      let o = 0;
      for (const a of arrs) { out.set(a, o); o += a.length; }
      return out;
    };
    const box = (type, ...content) => {
      const body = cat(content);
      return cat([u32(body.length + 8), str(type), body]);
    };
    const fullbox = (type, version, flags, ...content) =>
      box(type, u8([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...content);
    // MPEG-4 descriptor (used inside esds) with a 4-byte length.
    const descr = (tag, ...content) => {
      const body = cat(content), n = body.length;
      return cat([u8([tag, 0x80 | ((n >> 21) & 127), 0x80 | ((n >> 14) & 127), 0x80 | ((n >> 7) & 127), n & 127]), body]);
    };
    const matrix = cat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);
    const bytesOf = list => list.reduce((s, x) => s + x.data.length, 0);
    const dinf = () => box('dinf', fullbox('dref', 0, 0, u32(1), fullbox('url ', 0, 1)));

    const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    const videoOffset = ftyp.length + 8;
    const audioOffset = videoOffset + bytesOf(video.samples);
    const mdatSize = 8 + bytesOf(video.samples) + (audio ? bytesOf(audio.samples) : 0);

    // Movie timescale is 1000 (ms). Video media timescale = fps (1 tick per frame).
    const vn = video.samples.length;
    const vDurMs = Math.round(vn * 1000 / video.fps);
    const AAC_FRAME = 1024;
    const an = audio ? audio.samples.length : 0;
    const aDurMs = audio ? Math.round(an * AAC_FRAME * 1000 / audio.sampleRate) : 0;

    function sampleTables(list, delta, offset, withSync) {
      const n = list.length;
      const tables = [fullbox('stts', 0, 0, u32(1), u32(n), u32(delta))];
      if (withSync) {
        const keys = [];
        list.forEach((s, i) => { if (s.key) keys.push(i + 1); });
        tables.push(fullbox('stss', 0, 0, u32(keys.length), ...keys.map(u32)));
      }
      tables.push(
        fullbox('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
        fullbox('stsz', 0, 0, u32(0), u32(n), ...list.map(s => u32(s.data.length))),
        fullbox('stco', 0, 0, u32(1), u32(offset)));
      return tables;
    }

    const cs = video.colorSpace;
    const avc1 = box('avc1',
      zeros(6), u16(1),                 // reserved, data_reference_index
      zeros(16),                        // pre_defined / reserved
      u16(video.width), u16(video.height),
      u32(0x00480000), u32(0x00480000), // 72 dpi
      u32(0), u16(1),                   // reserved, frame_count
      zeros(32),                        // compressor name
      u16(0x0018), u16(0xFFFF),         // depth, pre_defined
      box('avcC', video.avcC),
      box('colr', str('nclx'),
        u16(PRIMARIES[cs && cs.primaries] ?? 1),
        u16(TRANSFER[cs && cs.transfer] ?? 1),
        u16(MATRIX[cs && cs.matrix] ?? 1),
        u8([cs && cs.fullRange ? 0x80 : 0])));
    const videoTrak = box('trak',
      fullbox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(vDurMs),
        zeros(8), u16(0), u16(0), u16(0), u16(0), matrix, u32(video.width * 65536), u32(video.height * 65536)),
      box('mdia',
        fullbox('mdhd', 0, 0, u32(0), u32(0), u32(video.fps), u32(vn), u16(0x55C4), u16(0)),
        fullbox('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('VideoHandler'), u8([0])),
        box('minf',
          fullbox('vmhd', 0, 1, zeros(8)),
          dinf(),
          box('stbl', fullbox('stsd', 0, 0, u32(1), avc1), ...sampleTables(video.samples, 1, videoOffset, true)))));

    let audioTrak = null;
    if (audio) {
      const esds = fullbox('esds', 0, 0,
        descr(3, u16(2), u8([0]),                         // ES_ID, flags
          descr(4, u8([0x40, 0x15]), u8([0, 0, 0]),       // AAC, audio stream, buffer size
            u32(audio.bitrate), u32(audio.bitrate),       // max / average bitrate
            descr(5, audio.asc)),                         // AudioSpecificConfig
          descr(6, u8([2]))));
      const mp4a = box('mp4a',
        zeros(6), u16(1),                                 // reserved, data_reference_index
        zeros(8),                                         // reserved
        u16(audio.channels), u16(16), u16(0), u16(0),     // channels, sample size, pre_defined, reserved
        u32(audio.sampleRate * 65536),                    // sample rate (16.16)
        esds);
      audioTrak = box('trak',
        fullbox('tkhd', 0, 3, u32(0), u32(0), u32(2), u32(0), u32(aDurMs),
          zeros(8), u16(0), u16(1), u16(0x0100), u16(0), matrix, u32(0), u32(0)),
        box('mdia',
          fullbox('mdhd', 0, 0, u32(0), u32(0), u32(audio.sampleRate), u32(an * AAC_FRAME), u16(0x55C4), u16(0)),
          fullbox('hdlr', 0, 0, u32(0), str('soun'), zeros(12), str('SoundHandler'), u8([0])),
          box('minf',
            fullbox('smhd', 0, 0, u16(0), u16(0)),
            dinf(),
            box('stbl', fullbox('stsd', 0, 0, u32(1), mp4a), ...sampleTables(audio.samples, AAC_FRAME, audioOffset, false)))));
    }

    const mvhd = fullbox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(Math.max(vDurMs, aDurMs)),
      u32(0x00010000), u16(0x0100), zeros(10), matrix, zeros(24), u32(audio ? 3 : 2));
    const moov = audioTrak ? box('moov', mvhd, videoTrak, audioTrak) : box('moov', mvhd, videoTrak);

    const parts = [ftyp, u32(mdatSize), str('mdat')];
    for (const s of video.samples) parts.push(s.data);
    if (audio) for (const s of audio.samples) parts.push(s.data);
    parts.push(moov);
    return new Blob(parts, { type: 'video/mp4' });
  }

  // ---------- WebM fallback via MediaRecorder (real time) ----------
  async function recordWebm(mime, opts, audioBuffer, draw, canvas, progress) {
    const { fps, frameCount, bitrate } = opts;
    draw(0);
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    let actx = null, src = null;
    if (audioBuffer) {
      actx = new AudioContext({ sampleRate: audioBuffer.sampleRate });
      await actx.resume();
      const dest = actx.createMediaStreamDestination();
      src = actx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);
      dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: AUDIO_BITRATE });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(r => { rec.onstop = r; });
    rec.start();
    if (src) src.start();
    const frameMs = 1000 / fps;
    const t0 = performance.now();
    for (let i = 0; i < frameCount; i++) {
      draw(i);
      if (track.requestFrame) track.requestFrame();
      try { progress(i / frameCount); } catch (e) { try { if (src) src.stop(); rec.stop(); } catch (err) { /* stopped already */ } stream.getTracks().forEach(t => t.stop()); if (actx) actx.close(); throw e; }
      const wait = t0 + (i + 1) * frameMs - performance.now();
      await new Promise(r => setTimeout(r, Math.max(0, wait)));
    }
    // WebM only stores when each frame starts, so add the last frame again as an end marker.
    // That way the real last frame is shown for its full time.
    draw(frameCount - 1);
    if (track.requestFrame) track.requestFrame();
    await new Promise(r => setTimeout(r, 100));
    rec.stop();
    await stopped;
    stream.getTracks().forEach(t => t.stop());
    if (actx) actx.close();
    progress(1);
    return new Blob(chunks, { type: 'video/webm' });
  }

  global.exportVideo = exportVideo;
  global.videoSupport = videoSupport;
})(window);
