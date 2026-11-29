import React, {useState} from 'react';
import TvFocusable from '../components/TvFocusable';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking, StatusBar,
} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {getLegalDocs, getUpdated} from '../config/legal';
import {TELEGRAM_URL, DISCORD_URL} from '../config/links';

// מסך מידע ותנאים. הטקסט מקומי ולא נמשך מהרשת, כדי שהוא ייפתח גם בלי
// חיבור — וגם כדי שחנות האפליקציות תראה מדיניות פרטיות זמינה תמיד.
export default function LegalScreen({route, navigation}) {
  // נקרא בכל ציור ולא בזמן ייבוא, כדי ששינוי שפה ישתקף כאן מיד.
  const LEGAL_DOCS = getLegalDocs();
  const UPDATED = getUpdated();
  const initial = route?.params?.doc;
  const startIndex = Math.max(0, LEGAL_DOCS.findIndex(d => d.key === initial));
  const [index, setIndex] = useState(startIndex);
  const doc = LEGAL_DOCS[index];

  const open = url => Linking.openURL(url).catch(() => {});

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0b0b0b" />
      <View style={styles.topBar}>
        <TvFocusable onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backTxt}>✕</Text>
        </TvFocusable>
        <Text style={styles.topTitle}>מידע ותנאים</Text>
        <View style={styles.backBtn} />
      </View>

      {/* ── למה ה-style הזה חובה ────────────────────────────────────────
          ScrollView **אופקי** בתוך מיכל אנכי לא יודע מה הגובה שלו: הוא
          נמתח על השטח הפנוי במקום לתפוס את גובה השורה שלו, והתוכן
          שמתחתיו נדרס עליו. בסרטון מהשטח רואים את הטקסט של "אודות
          ZOVEX" יושב על גבי הצ'יפים.
          ‎flexGrow:0‎ + ‎flexShrink:0‎ מצמידים אותו לגובה התוכן. */}
      <ScrollView
        horizontal
        style={styles.tabsWrap}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}>
        {LEGAL_DOCS.map((d, i) => (
          <TvFocusable
            key={d.key}
            onPress={() => setIndex(i)}
            style={[styles.tab, i === index && styles.tabOn]}
            activeOpacity={0.8}>
            <Text style={[styles.tabTxt, i === index && styles.tabTxtOn]}>{d.tab}</Text>
          </TvFocusable>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.h1}>{doc.title}</Text>
        <Text style={styles.updated}>עודכן: {UPDATED}</Text>

        {doc.sections.map(([heading, paras]) => (
          <View key={heading} style={styles.section}>
            <Text style={styles.h2}>{heading}</Text>
            {paras.map((p, i) => (
              <Text key={i} style={styles.p}>{p}</Text>
            ))}
          </View>
        ))}

        <View style={styles.footer}>
          <TvFocusable onPress={() => open(DISCORD_URL)}>
            <Text style={[styles.link, {color: '#7c85f5'}]}>דיסקורד</Text>
          </TvFocusable>
          <TvFocusable onPress={() => open(TELEGRAM_URL)}>
            <Text style={[styles.link, {color: '#5b9bd5'}]}>טלגרם</Text>
          </TvFocusable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  container: {flex: 1, backgroundColor: '#0b0b0b'},
  topBar: {
    // ✕ בשמאל, כמו בנגן ובהגדרות. היה כאן row-reverse, ולכן הוא נחת
    // בימין — שני מסכים מלאים שנפתחים מאותו תפריט, והכפתור לסגור
    // בצדדים הפוכים. המשתמש לומד איפה סוגרים ואז זה זז.
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#1c1c1c',
  },
  backBtn: {width: 38, height: 38, alignItems: 'center', justifyContent: 'center'},
  backTxt: {color: '#fff', fontSize: 20},
  topTitle: {color: '#fff', fontSize: 16, fontWeight: '800'},

  tabsWrap: {flexGrow: 0, flexShrink: 0},
  tabs: {flexDirection: 'row-reverse', paddingHorizontal: 12, paddingVertical: 12, gap: 8},
  tab: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, marginLeft: 8,
    backgroundColor: '#1a1a1a', borderWidth: 1, borderColor: '#2a2a2a',
  },
  tabOn: {backgroundColor: '#E50924', borderColor: '#E50924'},
  tabTxt: {color: '#aaa', fontSize: 13, fontWeight: '700'},
  tabTxtOn: {color: '#fff'},

  body: {paddingHorizontal: 18, paddingBottom: 50},
  h1: {color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'right', marginTop: 6},
  updated: {color: '#777', fontSize: 12, textAlign: 'right', marginTop: 4, marginBottom: 20},
  section: {marginBottom: 20},
  h2: {color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'right', marginBottom: 6},
  p: {color: '#ccc', fontSize: 14, lineHeight: 22, textAlign: 'right', marginBottom: 7},

  footer: {
    flexDirection: 'row-reverse', gap: 16, borderTopWidth: 1, borderTopColor: '#222',
    paddingTop: 16, marginTop: 10,
  },
  link: {fontSize: 14, fontWeight: '700', marginLeft: 16},
}));
