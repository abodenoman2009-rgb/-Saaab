import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BargeInVadDetector,
  computeFrameSpeechFeaturesFromFloat32,
  computeFrameSpeechFeaturesFromInt16,
  LiveTurnCancellationGuard,
} from '../packages/shared/vad';

function makeSpeechToneFloat32(length: number, amplitude: number, freqHz = 260, sampleRate = 16000) {
  const arr = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    arr[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return arr;
}

test('computeFrameSpeechFeaturesFromFloat32 and Int16 compute bounded RMS, peak, and speech ZCR', () => {
  const samples = makeSpeechToneFloat32(480, 0.25);
  const f32 = computeFrameSpeechFeaturesFromFloat32(samples);
  assert.ok(f32.rms > 0.3 && f32.rms <= 1);
  assert.ok(f32.peak > 0.24 && f32.peak <= 0.26);
  assert.ok(f32.zcr > 0.02 && f32.zcr < 0.2);

  const int16 = new Int16Array(480);
  for (let i = 0; i < 480; i++) int16[i] = Math.round(samples[i] * 32767);
  const i16 = computeFrameSpeechFeaturesFromInt16(int16);
  assert.ok(Math.abs(i16.rms - f32.rms) < 0.01);
});

test('BargeInVadDetector ignores speaker echo bleed while assistant is speaking', () => {
  const vad = new BargeInVadDetector();

  // Simulate 15 frames (450ms) of loud assistant speech causing residual AEC mic bleed (~0.07 RMS)
  for (let i = 0; i < 15; i++) {
    const out = vad.step({
      rms: 0.07,
      peak: 0.05,
      zcr: 0.05,
      assistantSpeaking: true,
      assistantOutputLevel: 0.6,
      bargeInEnabled: true,
    });
    assert.equal(out.bargeInTriggered, false);
    assert.equal(out.passAudio, false);
  }
});

test('BargeInVadDetector rejects a single transient click frame during assistant speech', () => {
  const vad = new BargeInVadDetector();

  const spike = vad.step({
    rms: 0.55,
    peak: 0.4,
    zcr: 0.08,
    assistantSpeaking: true,
    assistantOutputLevel: 0.2,
    bargeInEnabled: true,
  });
  assert.equal(spike.bargeInTriggered, false);

  const backToQuiet = vad.step({
    rms: 0.02,
    peak: 0.01,
    zcr: 0.04,
    assistantSpeaking: true,
    assistantOutputLevel: 0.2,
    bargeInEnabled: true,
  });
  assert.equal(backToQuiet.bargeInTriggered, false);
});

test('BargeInVadDetector triggers rapid barge-in within 60-90ms of real speech and supports repeated turns', () => {
  const vad = new BargeInVadDetector();

  // Turn 1: Assistant speaks, user speaks clearly across 2 fast-track frames (60ms)
  const f1 = vad.step({
    rms: 0.45,
    peak: 0.25,
    zcr: 0.06,
    assistantSpeaking: true,
    assistantOutputLevel: 0.25,
    bargeInEnabled: true,
  });
  assert.equal(f1.bargeInTriggered, false);

  const f2 = vad.step({
    rms: 0.48,
    peak: 0.27,
    zcr: 0.06,
    assistantSpeaking: true,
    assistantOutputLevel: 0.25,
    bargeInEnabled: true,
  });
  assert.equal(f2.bargeInTriggered, true);
  assert.equal(f2.passAudio, true);
  assert.equal(f2.inBargeInTurn, true);

  // Subsequent frames in same interrupting user turn pass immediately in full-duplex
  const f3 = vad.step({
    rms: 0.35,
    peak: 0.2,
    zcr: 0.05,
    assistantSpeaking: true,
    assistantOutputLevel: 0,
    bargeInEnabled: true,
  });
  assert.equal(f3.bargeInTriggered, false);
  assert.equal(f3.passAudio, true);

  // Assistant stops speaking to process user question -> detector re-arms cleanly
  vad.step({
    rms: 0.02,
    peak: 0.01,
    zcr: 0.04,
    assistantSpeaking: false,
    assistantOutputLevel: 0,
    bargeInEnabled: true,
  });

  // Turn 2: Assistant speaks again -> user interrupts a second time with normal speech (3 frames = 90ms)
  let triggeredCount = 0;
  for (let i = 0; i < 4; i++) {
    const res = vad.step({
      rms: 0.32,
      peak: 0.16,
      zcr: 0.06,
      assistantSpeaking: true,
      assistantOutputLevel: 0.2,
      bargeInEnabled: true,
    });
    if (res.bargeInTriggered) triggeredCount += 1;
  }
  assert.equal(triggeredCount, 1);
});

test('BargeInVadDetector respects bargeInEnabled=false and manual mute strictly', () => {
  const vad = new BargeInVadDetector();

  for (let i = 0; i < 5; i++) {
    const disabled = vad.step({
      rms: 0.85,
      peak: 0.6,
      zcr: 0.07,
      assistantSpeaking: true,
      assistantOutputLevel: 0.1,
      bargeInEnabled: false,
    });
    assert.equal(disabled.bargeInTriggered, false);
    assert.equal(disabled.passAudio, false);
  }

  const muted = vad.step({
    rms: 0.85,
    peak: 0.6,
    zcr: 0.07,
    assistantSpeaking: false,
    assistantOutputLevel: 0,
    bargeInEnabled: true,
    manuallyMuted: true,
  });
  assert.equal(muted.passAudio, false);
});

test('LiveTurnCancellationGuard suppresses stale audio after barge-in until new turn starts', () => {
  const guard = new LiveTurnCancellationGuard(1400);

  // Assistant is generating Turn 1
  assert.equal(guard.shouldForwardModelOutput(100), true);
  assert.equal(guard.isModelTurnActive, true);

  // User interrupts at t=200ms -> stale Turn 1 chunks must be dropped
  assert.equal(guard.onClientInterrupt(200), true);
  assert.equal(guard.isSuppressing, true);
  assert.equal(guard.shouldForwardModelOutput(250), false);
  assert.equal(guard.shouldForwardModelOutput(320), false);

  // Server acknowledges upstream interruption -> suppression clears for Turn 2
  guard.onServerInterrupted();
  assert.equal(guard.isSuppressing, false);
  assert.equal(guard.shouldForwardModelOutput(360), true);

  // Turn 2 completes naturally
  guard.onServerTurnComplete();
  assert.equal(guard.isModelTurnActive, false);

  // Interrupting AFTER turnComplete does not suppress the next response
  assert.equal(guard.onClientInterrupt(500), false);
  assert.equal(guard.shouldForwardModelOutput(550), true);
});
