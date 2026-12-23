/** 紧凑课表预览(横向滚动): 课表数据设置 / 周次详情共用 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import type { Timetable } from '@/lib/timetable/timetable';
import { WEEK_LABELS } from '@/lib/timetable/timetable-data';

const CELL_W = 88;

export function TimetablePreview({ tt }: { tt: Timetable }) {
  const colors = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{ paddingBottom: 6 }}>
        <View style={{ flexDirection: 'row' }}>
          <View style={[styles.cell, styles.headCell, { width: 44 }]}>
            <Text style={[styles.headText, { color: colors.textSecondary }]}>节次</Text>
          </View>
          {WEEK_LABELS.map((d) => (
            <View key={d} style={[styles.cell, styles.headCell]}>
              <Text style={[styles.headText, { color: colors.textSecondary }]}>{d}</Text>
            </View>
          ))}
        </View>
        {tt.rows.map((row) => (
          <View key={row.index} style={{ flexDirection: 'row' }}>
            <View style={[styles.cell, { width: 44, justifyContent: 'center' }]}>
              <Text style={{ color: colors.textSecondary, fontSize: 10 }}>{row.period}</Text>
            </View>
            {row.days.map((list, i) => (
              <View key={i} style={styles.cell}>
                {list
                  .filter((c) => c.name)
                  .map((c, k) => (
                    <View key={k} style={{ marginBottom: 2 }}>
                      <Text style={{ color: colors.text, fontSize: 10.5 }} numberOfLines={2}>
                        {c.name}
                      </Text>
                      {!!c.location && (
                        <Text style={{ color: colors.textSecondary, fontSize: 9.5 }} numberOfLines={1}>
                          @{c.location}
                        </Text>
                      )}
                    </View>
                  ))}
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cell: {
    width: CELL_W,
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.28)',
    padding: 3,
  },
  headCell: { minHeight: 24, justifyContent: 'center', alignItems: 'center' },
  headText: { fontSize: 10.5, fontWeight: '700' },
});
