import React, {useMemo, useState, useCallback} from 'react';
import TvFocusable from '../components/TvFocusable';
import {colors, BTN_R} from '../theme/tokens';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
  ScrollView,
} from 'react-native';
import {tvStyles} from '../theme/tvScale';
import {MetalFill, PlayTri} from '../theme/metal';
import {AuroraBackdrop} from '../theme/components';

import {getUserId} from '../api/userStore';

export default function SeriesScreen({route, navigation}) {
  const {seriesName, movies} = route.params;
  // null = "עוד לא נבחרה עונה", ולא 1. ברירת מחדל קשיחה של 1 מציגה רשימת
  // פרקים ריקה לכל סדרה שאין לה עונה שמסומנת 1 — והמסך נראה כאילו הסדרה
  // שבורה. העונה בפועל נגזרת למטה מהעונה הראשונה שקיימת בנתונים.
  const [selectedSeason, setSelectedSeason] = useState(null);

  const episodes = useMemo(
    () => movies.filter(m => m.series_name === seriesName),
    [movies, seriesName],
  );

  const seasons = useMemo(() => {
    const s = [
      ...new Set(episodes.map(e => e.season_number || 1)),
    ].sort((a, b) => a - b);
    return s;
  }, [episodes]);

  const activeSeason = selectedSeason ?? (seasons.length ? seasons[0] : null);

  const filtered = useMemo(
    () =>
      episodes
        .filter(e => activeSeason == null || (e.season_number || 1) === activeSeason)
        .sort((a, b) => (a.episode_number || 0) - (b.episode_number || 0)),
    [episodes, activeSeason],
  );

  const openEpisode = useCallback(item => {
    navigation.navigate('Player', {
      movie: item,
      startTime: 0,
      userId: getUserId(),
      seriesEpisodes: filtered,
    });
  }, [navigation, filtered]);

  const poster = episodes[0]?.thumbnail_url;
  const desc = episodes[0]?.description;

  return (
    <View style={styles.container}>
      <AuroraBackdrop height={360} />
      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            <View style={styles.header}>
              {poster && (
                <Image source={{uri: poster}} style={styles.poster} />
              )}
              <View style={styles.headerInfo}>
                <Text style={styles.seriesTitle}>{seriesName}</Text>
                <Text style={styles.epCount}>{episodes.length} פרקים</Text>
                {desc ? (
                  <Text style={styles.desc} numberOfLines={3}>
                    {desc}
                  </Text>
                ) : null}
              </View>
            </View>

            {seasons.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.seasonsRow}>
                {seasons.map(s => (
                  <TvFocusable
                    key={s}
                    onPress={() => setSelectedSeason(s)}
                    style={[
                      styles.seasonBtn,
                      activeSeason === s && styles.seasonBtnActive,
                    ]}>
                    {activeSeason === s && <MetalFill />}
                    <Text
                      style={[
                        styles.seasonText,
                        activeSeason === s && styles.seasonTextActive,
                      ]}>
                      עונה {s}
                    </Text>
                  </TvFocusable>
                ))}
              </ScrollView>
            )}
          </>
        }
        renderItem={({item}) => (
          <TvFocusable
            style={styles.epRow}
            activeOpacity={0.7}
            onPress={() => openEpisode(item)}>
            {item.thumbnail_url ? (
              <Image
                source={{uri: item.thumbnail_url}}
                style={styles.epThumb}
              />
            ) : (
              <View style={[styles.epThumb, styles.noThumb]}>
                <PlayTri size={18} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.epInfo}>
              <Text style={styles.epNum}>פרק {item.episode_number}{item.episode_number_end ? '+' + item.episode_number_end : ''}</Text>
              <Text style={styles.epTitle} numberOfLines={2}>
                {item.episode_title || item.title}
              </Text>
            </View>
          </TvFocusable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create(tvStyles({
  container: {flex: 1, backgroundColor: colors.bg},
  header: {flexDirection: 'row', padding: 16, alignItems: 'flex-start'},
  poster: {width: 80, height: 115, borderRadius: 18, resizeMode: 'cover'},
  headerInfo: {flex: 1, marginRight: 14},
  seriesTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'right',
  },
  epCount: {color: colors.textSecondary, fontSize: 13, marginTop: 4, textAlign: 'right'},
  desc: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 6,
    lineHeight: 18,
    textAlign: 'right',
  },
  seasonsRow: {
    paddingHorizontal: 12,
    marginBottom: 8,
    flexGrow: 0,
  },
  seasonBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 4,
    borderRadius: BTN_R,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  seasonBtnActive: {backgroundColor: colors.silver, borderColor: colors.silver},
  seasonText: {color: colors.textSecondary, fontWeight: '600'},
  seasonTextActive: {color: colors.ink},
  list: {paddingBottom: 30},
  epRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    marginHorizontal: 14,
    marginBottom: 10,
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  epThumb: {width: 130, height: 73, borderRadius: 14, resizeMode: 'cover'},
  noThumb: {
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  epInfo: {flex: 1, marginRight: 12},
  epNum: {
    color: colors.primaryHi,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'right',
  },
  epTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'right',
  },
}));
