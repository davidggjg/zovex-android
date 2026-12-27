// ─────────────────────────────────────────────────────────────────────────────
// ZOVEX · מסך תמיכה בתוך האפליקציה. מחליף את הפתיחה הישירה של טלגרם:
// המשתמש יכול לכתוב לנו צ'אט (תמיכה / חוות דעת / טיפ), המנהל רואה בפאנל ומגיב,
// והתשובה מופיעה כאן. כפתור טלגרם נשאר כאופציה.
// ─────────────────────────────────────────────────────────────────────────────
import React, {useEffect, useState, useRef, useCallback} from 'react';
import {t} from '../i18n';
import TvFocusable from '../components/TvFocusable';
import {
  View, Text, Modal, TouchableOpacity, TextInput, ScrollView,
  StyleSheet, Linking, ActivityIndicator, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {MetalFill, Ico} from '../theme/metal';
import {BTN_R} from '../theme/tokens';
import {TELEGRAM_URL, DISCORD_URL} from '../config/links';
import {sendFeedback, fetchMyFeedback} from '../api/movies';

// התוויות נקראות בזמן ציור ולא בזמן טעינת המודול, אחרת השפה נקבעת פעם
// אחת בעליית האפליקציה ולא מתעדכנת.
const KINDS = [
  {k: 'support', label: () => t('support.kind.support')},
  {k: 'review', label: () => t('support.kind.review')},
  {k: 'tip', label: () => t('support.kind.tip')},
];

// זהה לאתר (src/components/home/SupportModal.jsx): בלי אימייל אין מה לחסום
// אם מישהו כותב דברים פוגעניים, וזו כל הנקודה. מזהה מכשיר אקראי לא נותן
// שום דרך לחסום את אותו אדם בפעם הבאה (התקנה מחדש = מזהה חדש), ולכן מי
// שלא מחובר עם גוגל לא כותב בכלל - לא בתמיכה, לא בחוות דעת, לא בטיפ.
function resolveUserId(user) {
  return user && user.email ? 'g:' + user.email : null;
}

export default function SupportModal({visible, onClose, user, onLoginWithGoogle}) {
  const [userId, setUserId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [kind, setKind] = useState('support');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const pollRef = useRef(null);

  const refresh = useCallback(async uid => {
    const id = uid || userId;
    if (!id) return;
    const th = await fetchMyFeedback(id);
    if (th) setMessages(Array.isArray(th.messages) ? th.messages : []);
    setLoading(false);
  }, [userId]);

  // בכל פתיחה: אם מחוברים, טוען הודעות ומתחיל poll כל 15 שניות. אם לא -
  // אין מה לטעון, מסך ההתחברות מוצג במקום הצ'אט.
  useEffect(() => {
    if (!visible) {
      if (pollRef.current) clearInterval(pollRef.current);
      return;
    }
    const id = resolveUserId(user);
    setUserId(id);
    if (!id) { setLoading(false); return; }
    let alive = true;
    setLoading(true);
    (async () => {
      await refresh(id);
      if (!alive) return;
      pollRef.current = setInterval(() => refresh(id), 15000);
    })();
    return () => { alive = false; if (pollRef.current) clearInterval(pollRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, user]);

  useEffect(() => {
    if (scrollRef.current) setTimeout(() => scrollRef.current.scrollToEnd({animated: true}), 100);
  }, [messages]);

  const send = useCallback(async () => {
    const t = text.trim();
    if (!t || sending || !userId) return;
    setSending(true);
    // הוספה אופטימית מיידית
    const sent = {from: 'user', text: t, kind, ts: new Date().toISOString()};
    setMessages(m => [...m, sent]);
    setText('');
    const ok = await sendFeedback({
      userId, name: user?.name, email: user?.email, text: t, kind,
    });
    setSending(false);
    if (ok) { refresh(userId); return; }
    // [MESSAGE_NOT_LOST] קודם הודעה שלא נשלחה נשארה על המסך כאילו נשלחה,
    // ונעלמה ברענון הבא. עכשיו היא חוזרת לתיבה ואומרים שלא נשלחה.
    setMessages(m => m.filter(x => x !== sent));
    setText(cur => cur || t);
    Alert.alert('ההודעה לא נשלחה', 'אין כרגע חיבור לשרת. ההודעה נשמרה בתיבה — נסו לשלוח שוב.');
  }, [text, sending, userId, kind, user, refresh]);

  const kindLabel = k => { const f = (KINDS.find(x => x.k === k) || {}).label; return f ? f() : ''; };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <TvFocusable onPress={onClose} hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}>
              <Text style={styles.close}>✕</Text>
            </TvFocusable>
            <Text style={styles.title}>תמיכה וצ'אט עם המנהלים</Text>
            <View style={{width: 22}} />
          </View>

          {!userId ? (
            <View style={styles.gateBox}>
              <View style={styles.gateIcon}><Ico name="lock" size={28} color="#C9CCD4" /></View>
              <Text style={styles.gateTitle}>אנא התחברו עם Google כדי לכתוב</Text>
              <Text style={styles.gateSub}>
                {'תמיכה, חוות דעת וטיפ פתוחים רק למחוברים - כדי שנוכל לענות לכם אישית.'}
              </Text>
              {onLoginWithGoogle && (
                <TvFocusable style={styles.googleBtn} onPress={onLoginWithGoogle} focusNow>
                  <MetalFill />
                  <Text style={styles.googleTxt}>התחבר עם Google</Text>
                </TvFocusable>
              )}
            </View>
          ) : (
            <>
              {/* בחירת סוג ההודעה */}
              <View style={styles.kinds}>
                {KINDS.map(x => (
                  <TvFocusable
                    key={x.k}
                    style={[styles.kindBtn, kind === x.k && styles.kindBtnOn]}
                    onPress={() => setKind(x.k)}>
                    {kind === x.k && <MetalFill />}
                    <Text style={[styles.kindTxt, kind === x.k && styles.kindTxtOn]}>{x.label()}</Text>
                  </TvFocusable>
                ))}
              </View>

              {/* היסטוריית ההודעות */}
              {loading ? (
                <View style={styles.loadingBox}><ActivityIndicator color="#E01019" /></View>
              ) : (
                <ScrollView ref={scrollRef} style={styles.chat} contentContainerStyle={{paddingVertical: 8}}>
                  {messages.length === 0 ? (
                    <Text style={styles.empty}>
                      {'כתבו לנו כל דבר — בעיה, חוות דעת או רעיון לשיפור.\nנקרא ונחזור אליכם כאן'}
                    </Text>
                  ) : (
                    messages.map((m, i) => {
                      const mine = m.from === 'user';
                      return (
                        <View key={i} style={[styles.bubbleRow, mine ? styles.rowRight : styles.rowLeft]}>
                          <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleAdmin]}>
                            {mine && m.kind ? (
                              <Text style={styles.bubbleKind}>{kindLabel(m.kind)}</Text>
                            ) : null}
                            {!mine ? <Text style={styles.adminName}>ZOVEX · צוות</Text> : null}
                            <Text style={[styles.bubbleTxt, mine && styles.bubbleTxtMine]}>{m.text}</Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              )}

              {/* תיבת כתיבה */}
              <View style={styles.inputRow}>
                <TextInput
                  style={styles.input}
                  value={text}
                  onChangeText={setText}
                  placeholder={t('support.placeholder')}
                  placeholderTextColor="#777"
                  multiline
                  textAlign="right"
                />
                <TvFocusable
                  style={[styles.sendBtn, (!text.trim() || sending) && styles.sendBtnOff]}
                  onPress={send}
                  disabled={!text.trim() || sending}>
                  {!(!text.trim() || sending) && <MetalFill />}
                  <Text style={[styles.sendTxt, (!text.trim() || sending) && styles.sendTxtOff]}>{sending ? '...' : t('support.send')}</Text>
                </TvFocusable>
              </View>
            </>
          )}

          {/* ערוצים חיצוניים */}
          <TvFocusable
            style={styles.dcRow}
            onPress={() => Linking.openURL(DISCORD_URL).catch(() => {})}>
            <Text style={styles.dcTxt}>הצטרפו לשרת הדיסקורד</Text>
          </TvFocusable>
          <TvFocusable
            style={styles.tgRow}
            onPress={() => Linking.openURL(TELEGRAM_URL).catch(() => {})}>
            <Text style={styles.tgTxt}>או פנו אלינו בטלגרם</Text>
          </TvFocusable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create(tvStyles({
  overlay: {flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end'},
  sheet: {
    backgroundColor: '#111216', borderTopLeftRadius: 32, borderTopRightRadius: 32,
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 16, maxHeight: '88%',
  },
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10},
  title: {color: '#fff', fontSize: 16, fontWeight: '800'},
  close: {color: '#C9CCD4', fontSize: 20, fontWeight: '700', width: 22, textAlign: 'center'},
  kinds: {flexDirection: 'row', gap: 8, marginBottom: 8, justifyContent: 'center'},
  kindBtn: {
    paddingHorizontal: 12, paddingVertical: 9, borderRadius: BTN_R, overflow: 'hidden',
    backgroundColor: '#17181C', borderWidth: 1, borderColor: '#2C2E35',
  },
  kindBtnOn: {backgroundColor: '#C9CCD4', borderColor: '#C9CCD4'},
  kindTxt: {color: '#A9ACB6', fontSize: 13, fontWeight: '600'},
  kindTxtOn: {color: '#0C0C0E'},
  gateBox: {alignItems: 'center', paddingVertical: 34, paddingHorizontal: 20, gap: 12},
  gateIcon: {width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center',
             backgroundColor: '#1E2026', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)'},
  gateTitle: {color: '#fff', fontSize: 16, fontWeight: '800', textAlign: 'center'},
  gateSub: {color: '#A9ACB6', fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 300},
  googleBtn: {
    marginTop: 4, backgroundColor: '#C9CCD4', overflow: 'hidden', borderRadius: BTN_R,
    paddingHorizontal: 22, paddingVertical: 12,
  },
  googleTxt: {color: '#0C0C0E', fontSize: 14, fontWeight: '700'},
  loadingBox: {height: 160, justifyContent: 'center', alignItems: 'center'},
  chat: {maxHeight: 340, minHeight: 140},
  empty: {color: '#858893', fontSize: 14, textAlign: 'center', paddingVertical: 30, lineHeight: 22},
  bubbleRow: {marginVertical: 4, flexDirection: 'row'},
  rowRight: {justifyContent: 'flex-end'},
  rowLeft: {justifyContent: 'flex-start'},
  bubble: {maxWidth: '82%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8},
  bubbleMine: {backgroundColor: '#E01019', borderBottomRightRadius: 4},
  bubbleAdmin: {backgroundColor: '#1E2026', borderBottomLeftRadius: 4},
  bubbleKind: {color: 'rgba(255,255,255,0.75)', fontSize: 11, marginBottom: 2, textAlign: 'right'},
  adminName: {color: '#FF3A3C', fontSize: 11, fontWeight: '700', marginBottom: 2},
  bubbleTxt: {color: '#eee', fontSize: 14, textAlign: 'right', lineHeight: 20},
  bubbleTxtMine: {color: '#fff'},
  inputRow: {flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8},
  input: {
    flex: 1, backgroundColor: '#17181C', borderRadius: 24, color: '#fff',
    paddingHorizontal: 14, paddingVertical: 10, maxHeight: 100, fontSize: 14,
    borderWidth: 1, borderColor: '#2C2E35',
  },
  sendBtn: {backgroundColor: '#C9CCD4', overflow: 'hidden', borderRadius: BTN_R, paddingHorizontal: 18, paddingVertical: 12},
  sendBtnOff: {backgroundColor: '#1E2026'},
  sendTxtOff: {color: '#858893'},
  sendTxt: {color: '#0C0C0E', fontWeight: '800', fontSize: 14},
  tgRow: {alignItems: 'center', paddingTop: 12},
  tgTxt: {color: '#A9ACB6', fontSize: 13, fontWeight: '600'},
  dcRow: {backgroundColor: '#1E2026', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: BTN_R, paddingVertical: 12,
    alignItems: 'center', marginTop: 14},
  dcTxt: {color: '#fff', fontSize: 14, fontWeight: '800'},
}));
