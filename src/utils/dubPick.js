// ── מתורגם / מדובב: מה מציגים ומה מנגנים ─────────────────────────────────────
//
// ‎dubs.js‎ הוא הכלל שמחבר בין שתי הגרסאות, והוא זהה לזה שבאתר. כאן יושב מה
// שהאפליקציה מוסיפה מעליו, כפונקציות בלי מסך, כדי שאפשר יהיה לבדוק אותן.

import {buildDubs} from './dubs';

/**
 * הרשימה לתצוגה והזוגות.
 * שידורים חיים לא משתתפים: ערוץ בשם "שרק" אינו המקור של הסרט "שרק מדובב".
 */
export function buildCatalog(all) {
  const list = Array.isArray(all) ? all : [];
  const vod = list.filter(m => m && !m.is_live);
  const r = buildDubs(vod);
  if (!r.pairOf.size) return {movies: list, pairOf: r.pairOf};
  return {movies: list.filter(m => m && m.is_live).concat(r.movies), pairOf: r.pairOf};
}

/** הזוג של פריט, או ‎null‎ כשאין לו גרסה שנייה. */
export function pairFor(item, pairOf) {
  if (!item || item.is_live || !pairOf) return null;
  return pairOf.get(item.series_name ? 's:' + item.series_name : 'm:' + item.id) || null;
}

/** האם הפריט שנפתח הוא עצמו הגרסה המדובבת (המשך צפייה, קישור, הורדה). */
export function opensDubbed(item, pair) {
  if (!item || !pair) return false;
  return item.series_name ? item.series_name === pair.dub : item.id === pair.dub.id;
}

const isEpisode = m => !!(m && !m.isSeries && m.series_name && m.episode_number);

/**
 * מה דף הפרטים צריך לדעת.
 *   page        הפריט שהדף מציג: שם, פוסטר, תיאור, טריילר. בסרט תמיד המקור.
 *   name        הכותרת של סדרה, תמיד של המקור
 *   active      הפריט של הגרסה שנבחרה: ניגון, הורדה, היסטוריה, שיתוף
 *   seriesName  מאיזו סדרה לוקחים פרקים ועונות
 *   tapped      הפרק שנלחץ, או אותו פרק בגרסה השנייה אם הוא קיים בה
 */
export function dubView(item, pair, dubbed, seriesMap, all) {
  if (!item) return {page: null, name: '', active: null, seriesName: '', tapped: null};
  if (!pair) {
    return {page: item, name: item.series_name || '', active: item,
            seriesName: item.series_name || '', tapped: isEpisode(item) ? item : null};
  }
  if (!item.series_name) {
    // הפריט שנפתח נשאר עצמו: מ"המשך צפייה" הוא מגיע עם המיקום השמור שלו.
    const mine = m => (m.id === item.id ? item : m);
    return {page: mine(pair.sub), name: '', active: mine(dubbed ? pair.dub : pair.sub),
            seriesName: '', tapped: null};
  }
  const seriesName = dubbed ? pair.dub : pair.sub;
  const series = n => (item.isSeries && item.series_name === n ? item
    : (seriesMap && seriesMap[n]) || item);
  if (!isEpisode(item)) {
    return {page: series(pair.sub), name: pair.sub, active: series(seriesName),
            seriesName, tapped: null};
  }
  const tapped = item.series_name === seriesName ? item
    : (all || []).find(m => m && m.series_name === seriesName
        && (m.season_number || 1) === (item.season_number || 1)
        && m.episode_number === item.episode_number) || null;
  return {page: item, name: pair.sub, active: tapped || series(seriesName), seriesName, tapped};
}

/** העונה שמוצגת: הנבחרת, ואם אין אותה בגרסה הזאת — הראשונה שיש. */
export function seasonFor(selected, seasons) {
  if (selected != null && (!seasons.length || seasons.includes(selected))) return selected;
  return seasons.length ? seasons[0] : null;
}

/** כל המזהים שמסמנים סרט אחד במועדפים: הכרטיס, והגרסה השנייה אם יש. */
export function favIdsOf(item, pair) {
  if (!item) return [];
  if (!pair || item.series_name) return [String(item.id)];
  return [String(pair.sub.id), String(pair.dub.id)];
}

/**
 * רשימת המועדפים. מי ששמר את הגרסה המדובבת לפני האיחוד רואה את הכרטיס
 * המאוחד (‎_dubId‎), ופרק מדובב שנשמר נשאר פרק, כי אין לו כרטיס מאוחד.
 */
export function favouriteItems(all, shown, pairOf, favIds) {
  if (!favIds || !favIds.size) return [];
  const has = id => id != null && favIds.has(String(id));
  const out = shown.filter(m => m && (has(m.id) || has(m._dubId)));
  if (!pairOf || !pairOf.size) return out;
  const dubEps = all.filter(m => {
    if (!m || !m.series_name || !has(m.id)) return false;
    const p = pairOf.get('s:' + m.series_name);
    return !!p && p.dub === m.series_name;
  });
  return dubEps.length ? out.concat(dubEps) : out;
}
