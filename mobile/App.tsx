import React, { useRef, useState } from 'react';
import {
  I18nManager,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import type { Message } from '../packages/shared/types';

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

export default function MobileApp() {
  const [messages, setMessages] = useState<Array<Pick<Message, 'id' | 'role' | 'content' | 'mode'>>>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);

  const sendMessage = async (text: string, mode: 'text' | 'voice' = 'text') => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const userEntry = { id: String(Date.now()), role: 'user' as const, content: trimmed, mode };
    const nextHistory = [...messages, userEntry];
    setMessages(nextHistory);
    setDraft('');
    setBusy(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: messages.map((m) => ({ role: m.role, content: m.content, mode: m.mode })),
          languageMode: 'auto',
          arabicDialect: 'ar-MSA',
          toneStyle: 'balanced',
        }),
      });
      const rawSse = await res.text();
      let reply = '';
      for (const line of rawSse.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          const payload = JSON.parse(line.slice(5).trim()) as { text?: string };
          if (payload.text) reply = payload.text.length > reply.length ? payload.text : reply + payload.text;
        } catch {
          // ignore partial frames
        }
      }
      if (reply) {
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-a`, role: 'assistant', content: reply, mode },
        ]);
        if (mode === 'voice') await speak(reply);
      }
    } finally {
      setBusy(false);
    }
  };

  const speak = async (text: string) => {
    await soundRef.current?.unloadAsync();
    const res = await fetch(`${API_BASE_URL}/api/voice/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voiceId: 'Charon', toneStyle: 'balanced', language: 'auto' }),
    });
    if (!res.ok) return;
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const fileUri = `${FileSystem.cacheDirectory}rafiq-reply.wav`;
    await FileSystem.writeAsStringAsync(fileUri, btoa(bin), {
      encoding: FileSystem.EncodingType.Base64,
    });
    const { sound } = await Audio.Sound.createAsync({ uri: fileUri }, { shouldPlay: true });
    soundRef.current = sound;
  };

  const toggleRecord = async () => {
    if (recording) {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) return;
      const audioBase64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const res = await fetch(`${API_BASE_URL}/api/voice/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType: 'audio/m4a', languageMode: 'auto' }),
      });
      const data = (await res.json()) as { text?: string };
      if (data.text) await sendMessage(data.text, 'voice');
      return;
    }

    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) return;
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    const { recording: nextRec } = await Audio.Recording.createAsync(
      Audio.RecordingOptionsPresets.HIGH_QUALITY,
    );
    setRecording(nextRec);
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.brand}>رفيق</Text>
        <Text style={styles.state}>{recording ? 'يستمع…' : busy ? 'يفكّر…' : 'جاهز'}</Text>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.role === 'user' ? styles.userBubble : styles.aiBubble]}>
            <Text style={styles.bubbleText}>{m.content}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.composer}>
        <Pressable onPress={toggleRecord} style={[styles.btn, recording && styles.recBtn]}>
          <Text style={styles.btnText}>{recording ? 'إيقاف' : 'صوت'}</Text>
        </Pressable>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder="اكتب لرفيق…"
          placeholderTextColor="#64748B"
        />
        <Pressable onPress={() => sendMessage(draft, 'text')} style={styles.sendBtn}>
          <Text style={styles.btnText}>إرسال</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#080B12' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#1E293B' },
  brand: { color: '#F8FAFC', fontSize: 20, fontWeight: '700' },
  state: { color: '#94A3B8', fontSize: 13 },
  list: { flex: 1 },
  listContent: { padding: 16, gap: 12 },
  bubble: { padding: 14, borderRadius: 16, maxWidth: '86%' },
  userBubble: { alignSelf: 'flex-start', backgroundColor: '#4F46E5' },
  aiBubble: { alignSelf: 'flex-end', backgroundColor: '#0F1525', borderWidth: 1, borderColor: '#1E293B' },
  bubbleText: { color: '#F8FAFC', fontSize: 15, lineHeight: 24 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: '#1E293B' },
  input: { flex: 1, color: '#F8FAFC', backgroundColor: '#0F1525', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  btn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: '#1E293B' },
  recBtn: { backgroundColor: '#DC2626' },
  sendBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: '#4F46E5' },
  btnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
});
