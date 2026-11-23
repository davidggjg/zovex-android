import AsyncStorage from '@react-native-async-storage/async-storage';

// ── מי המשתמש, לצורך x-user-id ─────────────────────────────────────────────
//
// באג שהיה כאן: ‎getUserId()‎ החזיר תמיד מזהה אקראי מקומי (‎u_…‎) שנוצר
// על המכשיר. באתר המזהה הוא ה-sub של גוגל, ולכן ההיסטוריה, ההמשך-צפייה
// והמועדפים **לא היו משותפים** בין האתר לאפליקציה — וגם לא בין שני
// מכשירים של אותו אדם.
//
// גרוע מזה, הם לא היו עקביים אפילו בתוך האפליקציה: מסך הבית שלח את
// ‎user.id‎ (ה-sub הנכון) ומסך הסדרה שלח את ‎getUserId()‎ — כלומר אותו
// פרק נשמר תחת שני מזהים שונים לפי המסך שממנו נפתח.
//
// עכשיו: מחובר לגוגל → ה-sub, בלי שום קידומת, בדיוק כמו באתר. אורח →
// המזהה המקומי, שמאפשר המשך-צפייה גם בלי חשבון.
let _anonId = null;
let _googleSub = null;

export const getUserId = () => _googleSub || _anonId;

/** המזהה האנונימי של המכשיר, גם כשמחובר — לדיווחים ולתמיכה. */
export const getDeviceId = () => _anonId;

/** נקרא בכניסה/יציאה מחשבון גוגל. null = התנתק. */
export const setGoogleSub = sub => {
  _googleSub = sub ? String(sub) : null;
};

// שם ישן, נשאר כדי לא לשבור קריאות קיימות.
export const setUserId = id => { _anonId = id; };

export async function initUserId() {
  try {
    let id = await AsyncStorage.getItem('zovex_user_id');
    if (!id) {
      id = 'u_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      await AsyncStorage.setItem('zovex_user_id', id);
    }
    _anonId = id;
  } catch (_) {
    _anonId = 'u_' + Math.random().toString(36).slice(2);
  }
}
